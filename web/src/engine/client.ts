import { STOPPED_MESSAGE, WorkerChannel } from "./channel";
import { mayFallBack, resolveDevice } from "./device";
import { makeProgress } from "./progress";
import type {
  AlignOutput,
  AlignParams,
  BatchTiming,
  DeviceChoice,
  DeviceSpeed,
  EmbedBatch,
  EmbedRequest,
  EmbedResults,
  EmbeddingDevice,
  EngineStatus,
  Method,
  ModelInfo,
  Progress,
  PyRequest,
  PyResults,
  Request,
  Results,
  SpeedResult,
  SpeedSamples,
  StressRequest,
  StressResults,
} from "./protocol";
import { EMBED_BATCH_SIZE, lengthOrder, passageCost } from "./sampling";
import { mergeStatus } from "./status";
import { chooseThreads } from "./threads";

export type ProgressListener = (progress: Progress) => void;
export type StatusListener = (status: EngineStatus) => void;

const SPEED_WARMUP_SIZE = 8;
const MIN_ETA_ELAPSED_SECONDS = 3;
const NO_MODEL = "The language model information is not available yet";

interface SpeedRange {
  start: number;
  end: number;
}

const WHOLE: SpeedRange = { start: 0, end: 1 };
const FIRST_HALF: SpeedRange = { start: 0, end: 0.5 };
const SECOND_HALF: SpeedRange = { start: 0.5, end: 1 };

type PyChannel = WorkerChannel<PyRequest, PyResults>;
type EmbedChannel = WorkerChannel<EmbedRequest, EmbedResults>;
type StressChannel = WorkerChannel<StressRequest, StressResults>;

interface EmbeddedVectors {
  vectors: Float32Array<ArrayBuffer>;
  dim: number;
}

function deviceName(device: EmbeddingDevice): string {
  return device === "wasm" ? "processor" : "graphics card";
}

/** Asks the browser not to evict the cached model when disk space runs low. */
function keepStorage(): void {
  navigator.storage?.persist?.().catch(() => {});
}

export class EngineClient {
  private readonly listeners = new Set<ProgressListener>();
  private readonly statusListeners = new Set<StatusListener>();
  private readonly baseUrl = new URL(import.meta.env.BASE_URL, window.location.href)
    .href;
  private readonly threads = chooseThreads(
    window.crossOriginIsolated,
    navigator.hardwareConcurrency,
  );
  private readonly py: PyChannel;
  private readonly embedder: EmbedChannel;
  private readonly stresser: StressChannel;
  private model: ModelInfo | null = null;
  private epoch = 0;
  private status: EngineStatus = {
    threads: this.threads,
    isolated: window.crossOriginIsolated,
    webgpu: false,
    modelCached: false,
    modelDevice: null,
  };

  constructor() {
    this.py = new WorkerChannel<PyRequest, PyResults>(
      () =>
        new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
      (progress) => this.emit(progress),
    );
    this.embedder = new WorkerChannel<EmbedRequest, EmbedResults>(
      () =>
        new Worker(new URL("./embedWorker.ts", import.meta.url), {
          type: "module",
        }),
      (progress) => this.emit(progress),
    );
    this.stresser = new WorkerChannel<StressRequest, StressResults>(
      () =>
        new Worker(new URL("../stress/stressWorker.ts", import.meta.url), {
          type: "module",
        }),
      (progress) => this.emit(progress),
    );
  }

  private emit(progress: Progress): void {
    for (const listener of this.listeners) listener(progress);
  }

  private publishStatus(): void {
    for (const listener of this.statusListeners) listener(this.status);
  }

  private patchStatus(patch: Partial<EngineStatus>): void {
    const next = mergeStatus(this.status, patch);
    if (next === null) return;
    this.status = next;
    this.publishStatus();
  }

  private requireModel(): ModelInfo {
    if (this.model === null) throw new Error(NO_MODEL);
    return this.model;
  }

  private assertCurrent(epoch: number): void {
    if (epoch !== this.epoch) throw new Error(STOPPED_MESSAGE);
  }

  subscribe(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private async bootEngine(): Promise<null> {
    const epoch = this.epoch;
    this.model = await this.py.call({ method: "boot", baseUrl: this.baseUrl });
    const probe = await this.embedder.call({ method: "probe", model: this.model });
    this.assertCurrent(epoch);
    this.status = { ...this.status, ...probe };
    this.publishStatus();
    return null;
  }

  private async loadEmbedder(
    choice: DeviceChoice,
    device: EmbeddingDevice,
  ): Promise<EmbeddingDevice> {
    const loaded = await this.embedder.call({
      method: "load",
      model: this.requireModel(),
      device,
      fallback: mayFallBack(choice),
      threads: this.threads,
    });
    this.patchStatus({ modelCached: true, modelDevice: loaded.device });
    keepStorage();
    return loaded.device;
  }

  private async ensureModel(choice: DeviceChoice): Promise<EmbeddingDevice> {
    const wanted = resolveDevice(choice, this.status.webgpu);
    if (this.status.modelDevice === wanted) return wanted;
    this.emit(makeProgress("model", "Loading the language model", 0));
    return this.loadEmbedder(choice, wanted);
  }

  private embedBatch(texts: string[]): Promise<EmbedBatch> {
    return this.embedder.call({ method: "embed", texts });
  }

  private async embedAll(texts: string[], epoch: number): Promise<EmbeddedVectors> {
    const order = lengthOrder(texts);
    const costs = texts.map(passageCost);
    const totalCost = costs.reduce((sum, cost) => sum + cost, 0);
    let vectors = new Float32Array(0);
    let dim = 0;
    let doneCost = 0;
    const started = performance.now();
    for (let start = 0; start < order.length; start += EMBED_BATCH_SIZE) {
      this.assertCurrent(epoch);
      const indices = order.slice(start, start + EMBED_BATCH_SIZE);
      const batch = await this.embedBatch(indices.map((i) => texts[i]));
      if (dim === 0) {
        dim = batch.dim;
        vectors = new Float32Array(texts.length * dim);
      }
      indices.forEach((textIndex, row) => {
        const rows = batch.vectors.subarray(row * dim, (row + 1) * dim);
        vectors.set(rows, textIndex * dim);
        doneCost += costs[textIndex];
      });
      const fraction = doneCost / totalCost;
      const elapsed = (performance.now() - started) / 1000;
      this.emit(
        makeProgress("embed", "Analysing sentences", fraction, {
          done: start + indices.length,
          total: texts.length,
          etaSeconds:
            elapsed >= MIN_ETA_ELAPSED_SECONDS && fraction > 0
              ? (elapsed * (1 - fraction)) / fraction
              : null,
        }),
      );
    }
    return { vectors, dim };
  }

  private async align(params: AlignParams): Promise<AlignOutput> {
    const epoch = this.epoch;
    this.emit(makeProgress("prepare", "Preparing the sentences", 0));
    const { source, target, maxSize, sourceStarts, targetStarts } = params;
    const texts = await this.py.call({
      method: "overlaps",
      source,
      target,
      maxSize,
    });
    const device = await this.ensureModel(params);
    this.assertCurrent(epoch);
    const embedStarted = performance.now();
    const { vectors, dim } = await this.embedAll(texts, epoch);
    const embedSeconds = (performance.now() - embedStarted) / 1000;
    this.emit(makeProgress("match", "Matching sentences", null));
    const pairs = await this.py.call(
      {
        method: "alignVectors",
        source,
        target,
        overlaps: texts,
        vectors,
        dim,
        maxSize,
        sourceStarts,
        targetStarts,
      },
      [vectors.buffer],
    );
    return { pairs, passages: texts.length, embedSeconds, device };
  }

  private async measureDevice(
    device: EmbeddingDevice,
    speed: SpeedSamples,
    epoch: number,
    range: SpeedRange,
  ): Promise<DeviceSpeed> {
    const choice: DeviceChoice = { device, autoDevice: device };
    const detail = `Testing the ${deviceName(device)}`;
    const at = (share: number) => range.start + (range.end - range.start) * share;
    this.emit(makeProgress("speed", detail, at(0)));
    await this.ensureModel(choice);
    this.assertCurrent(epoch);
    await this.embedBatch(speed.samples[0].texts.slice(0, SPEED_WARMUP_SIZE));
    const timings: BatchTiming[] = [];
    for (const [done, sample] of speed.samples.entries()) {
      this.assertCurrent(epoch);
      const started = performance.now();
      await this.embedBatch(sample.texts);
      timings.push({
        position: sample.position,
        size: sample.texts.length,
        seconds: (performance.now() - started) / 1000,
      });
      this.emit(makeProgress("speed", detail, at((done + 1) / speed.samples.length)));
    }
    return { passages: speed.passages, timings };
  }

  private async measureWebGpu(
    speed: SpeedSamples,
    epoch: number,
  ): Promise<DeviceSpeed | null> {
    if (!this.status.webgpu) return null;
    try {
      return await this.measureDevice("webgpu", speed, epoch, FIRST_HALF);
    } catch {
      this.assertCurrent(epoch);
      return null;
    }
  }

  private async speedTest(speed: SpeedSamples): Promise<SpeedResult> {
    if (speed.samples.length === 0) {
      throw new Error("There is nothing to test the speed with");
    }
    const epoch = this.epoch;
    const webgpu = await this.measureWebGpu(speed, epoch);
    const wasm = await this.measureDevice(
      "wasm",
      speed,
      epoch,
      this.status.webgpu ? SECOND_HALF : WHOLE,
    );
    return { wasm, webgpu, threads: this.threads };
  }

  private async addStress(texts: string[]): Promise<string[]> {
    const epoch = this.epoch;
    this.emit(makeProgress("stressModel", "Loading the stress marks model", null));
    await this.stresser.call({ method: "load", threads: this.threads });
    this.assertCurrent(epoch);
    this.emit(
      makeProgress("stress", "Adding stress marks", 0, {
        done: 0,
        total: texts.length,
      }),
    );
    return this.stresser.call({ method: "stress", texts });
  }

  private dispatch(
    request: Request,
    transfer: Transferable[],
  ): Promise<Results[Method]> {
    switch (request.method) {
      case "boot":
        return this.bootEngine();
      case "loadModel":
        return this.ensureModel(request).then(() => null);
      case "speedTest":
        return this.speedTest(request.speed);
      case "addStress":
        return this.addStress(request.texts);
      case "align":
        return this.align(request);
      default:
        return this.py.call(request, transfer);
    }
  }

  call<M extends Method>(
    request: Request & { method: M },
    transfer: Transferable[] = [],
  ): Promise<Results[M]> {
    return this.dispatch(request, transfer) as Promise<Results[M]>;
  }

  boot(): Promise<null> {
    return this.bootEngine();
  }

  private stop(): void {
    this.epoch += 1;
    const reason = new Error(STOPPED_MESSAGE);
    this.py.terminate(reason);
    this.embedder.terminate(reason);
    this.stresser.terminate(reason);
    this.patchStatus({ modelDevice: null });
  }

  restart(): Promise<null> {
    this.stop();
    return this.bootEngine();
  }

  dispose(): void {
    this.stop();
    this.listeners.clear();
    this.statusListeners.clear();
  }
}
