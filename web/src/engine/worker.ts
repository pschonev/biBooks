import {
  type DataType,
  type FeatureExtractionPipeline,
  ModelRegistry,
  type ProgressInfo,
  env,
  pipeline,
} from "@huggingface/transformers";
import bootstrapPy from "./bootstrap.py?raw";
import type { ProjectFile } from "../state/project";
import type {
  AlignOutput,
  BatchTiming,
  BookRequest,
  Device,
  DeviceSpeed,
  EmbeddingDevice,
  EngineStatus,
  ExtractedBook,
  OverlapEstimate,
  Pair,
  Progress,
  ProgressKind,
  Request,
  RequestEnvelope,
  Results,
  RuntimeManifest,
  SpeedResult,
  SpeedSamples,
  WorkerMessage,
} from "./protocol";
import {
  EMBED_BATCH_SIZE,
  lengthOrder,
  passageCost,
  speedSamples,
} from "./sampling";

interface PyodideInstance {
  loadPackage(packages: string | string[]): Promise<void>;
  runPythonAsync(code: string): Promise<unknown>;
  globals: { get(key: string): unknown };
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    unlink(path: string): void;
  };
}

interface PyodideModule {
  loadPyodide(options: { indexURL: string }): Promise<PyodideInstance>;
}

interface PyBuffer {
  data: ArrayBufferView;
  release(): void;
}

interface PyBytesProxy {
  getBuffer(): PyBuffer;
  destroy(): void;
}

interface DeviceChoice {
  device: Device;
  autoDevice: EmbeddingDevice;
}

interface BatchReport {
  done: number;
  total: number;
  fraction: number;
  etaSeconds: number | null;
}

type PyCallable = (...args: unknown[]) => unknown;

env.allowLocalModels = false;

const SPEED_WARMUP_SIZE = 8;
const MIN_ETA_ELAPSED_SECONDS = 3;
const RESERVED_CORES = 2;
const MAX_THREADS = 12;
const MODEL_DTYPES: readonly DataType[] = [
  "auto",
  "fp32",
  "fp16",
  "q8",
  "int8",
  "uint8",
  "q4",
  "bnb4",
  "q4f16",
];
const CDN_CACHEABLE_SUFFIXES = [".whl", ".wasm", ".zip", "pyodide-lock.json"];
const PYODIDE_BROWSER_PACKAGES = [
  "micropip",
  "numpy",
  "msgspec",
  "jinja2",
  "beautifulsoup4",
];
const PYSBD_REQUIREMENT = "pysbd==0.3.4";
const WHEEL_DIRECTORY = "/tmp";
const WEBGPU_UNAVAILABLE =
  "The graphics card option is not available in this browser. Choose Automatic or Processor instead.";

function chooseThreads(): number {
  if (!self.crossOriginIsolated) return 1;
  const cores = navigator.hardwareConcurrency - RESERVED_CORES;
  return Math.min(MAX_THREADS, Math.max(1, cores || 1));
}

const THREADS = chooseThreads();

let pyodide: PyodideInstance | null = null;
let bootPromise: Promise<void> | null = null;
let manifest: RuntimeManifest | null = null;
let extractor: FeatureExtractionPipeline | null = null;
let extractorDevice: EmbeddingDevice | null = null;
let webGpuProbe: Promise<boolean> | null = null;
let threadsConfigured = false;
let uploadCounter = 0;
const pyFunctions = new Map<string, PyCallable>();

function post(message: WorkerMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

function report(
  kind: ProgressKind,
  detail: string,
  fraction: number | null,
  extra: Partial<Pick<Progress, "done" | "total" | "etaSeconds">> = {},
): void {
  const progress: Progress = {
    kind,
    detail,
    fraction,
    done: extra.done ?? 0,
    total: extra.total ?? 0,
    etaSeconds: extra.etaSeconds ?? null,
  };
  post({ type: "progress", progress });
}

function pythonErrorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const lastLine = err.message.trim().split("\n").at(-1);
  return lastLine ?? err.message;
}

function installPyodideFetchCache(indexURL: string, cacheName: string): void {
  if (typeof caches === "undefined") return;
  const nativeFetch = self.fetch.bind(self);
  self.fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const cacheable =
      url.startsWith(indexURL) &&
      CDN_CACHEABLE_SUFFIXES.some((suffix) => url.endsWith(suffix));
    if (!cacheable) return nativeFetch(input, init);
    try {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(url);
      if (cached) return cached;
      const response = await nativeFetch(input, init);
      if (response.ok) await cache.put(url, response.clone());
      return response;
    } catch {
      return nativeFetch(input, init);
    }
  };
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

function requirePyodide(): PyodideInstance {
  if (pyodide === null) throw new Error("Python runtime is not started");
  return pyodide;
}

function pyFunction(name: string): PyCallable {
  let fn = pyFunctions.get(name);
  if (fn === undefined) {
    fn = requirePyodide().globals.get(name) as PyCallable;
    pyFunctions.set(name, fn);
  }
  return fn;
}

function callPyText(name: string, ...args: unknown[]): string {
  return pyFunction(name)(...args) as string;
}

function callPyJson<T>(name: string, ...args: unknown[]): T {
  return JSON.parse(callPyText(name, ...args)) as T;
}

function callPyBytes(name: string, ...args: unknown[]): Uint8Array<ArrayBuffer> {
  const proxy = pyFunction(name)(...args) as PyBytesProxy;
  const buffer = proxy.getBuffer();
  try {
    const view = buffer.data;
    return new Uint8Array(
      view.buffer,
      view.byteOffset,
      view.byteLength,
    ).slice();
  } finally {
    buffer.release();
    proxy.destroy();
  }
}

async function installWheel(py: PyodideInstance, url: string): Promise<void> {
  const filename = url.slice(url.lastIndexOf("/") + 1);
  const path = `${WHEEL_DIRECTORY}/${filename}`;
  py.FS.writeFile(path, await fetchBytes(url));
  await py.runPythonAsync(
    `import micropip\nawait micropip.install(${JSON.stringify(`emfs:${path}`)}, deps=False)`,
  );
}

async function boot(baseUrl: string): Promise<void> {
  report("boot", "Fetching the runtime manifest", 0.03);
  const res = await fetch(new URL("runtime-manifest.json", baseUrl));
  if (!res.ok) {
    throw new Error(`Failed to load runtime-manifest.json (HTTP ${res.status})`);
  }
  const loaded = (await res.json()) as RuntimeManifest;
  manifest = loaded;
  const indexURL = `https://cdn.jsdelivr.net/pyodide/v${loaded.pyodideVersion}/full/`;
  installPyodideFetchCache(indexURL, `bibooks-pyodide-v${loaded.pyodideVersion}`);

  report("boot", "Loading the reading engine", 0.1);
  const module = (await import(
    /* @vite-ignore */ `${indexURL}pyodide.mjs`
  )) as PyodideModule;
  const py = await module.loadPyodide({ indexURL });

  report("boot", "Loading the text tools", 0.35);
  await py.loadPackage(PYODIDE_BROWSER_PACKAGES);

  report("boot", "Installing the matching tool", 0.55);
  await installWheel(py, new URL(loaded.vecalignWheel, baseUrl).href);

  report("boot", "Installing the sentence splitter", 0.7);
  await py.runPythonAsync(
    `import micropip\nawait micropip.install(${JSON.stringify(PYSBD_REQUIREMENT)})`,
  );

  report("boot", "Installing biBooks", 0.85);
  await installWheel(py, new URL(loaded.bibooksWheel, baseUrl).href);

  await py.runPythonAsync(bootstrapPy);
  pyodide = py;
  report("boot", "Ready", 1);
}

async function ensureBooted(): Promise<void> {
  if (bootPromise === null) throw new Error("Engine boot was never requested");
  await bootPromise;
}

interface GpuNavigator {
  gpu?: { requestAdapter(): Promise<object | null> };
}

async function probeWebGpu(): Promise<boolean> {
  const { gpu } = navigator as Navigator & GpuNavigator;
  if (gpu === undefined) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

function hasWebGpuAdapter(): Promise<boolean> {
  webGpuProbe ??= probeWebGpu();
  return webGpuProbe;
}

async function resolveDevice(choice: DeviceChoice): Promise<EmbeddingDevice> {
  const wanted = choice.device === "auto" ? choice.autoDevice : choice.device;
  if (wanted === "wasm") return "wasm";
  if (await hasWebGpuAdapter()) return "webgpu";
  if (choice.device === "webgpu") throw new Error(WEBGPU_UNAVAILABLE);
  return "wasm";
}

function parseDtype(value: string): DataType {
  const dtype = MODEL_DTYPES.find((candidate) => candidate === value);
  if (dtype === undefined) {
    throw new Error(`Unsupported model dtype in runtime manifest: ${value}`);
  }
  return dtype;
}

function reportDownload(info: ProgressInfo): void {
  if (info.status !== "progress_total") return;
  report("model", "Downloading the language model", info.progress / 100, {
    done: info.loaded,
    total: info.total,
  });
}

function configureThreads(): void {
  if (threadsConfigured) return;
  const wasm = env.backends.onnx.wasm;
  if (wasm !== undefined) wasm.numThreads = THREADS;
  threadsConfigured = true;
}

function createExtractor(
  loaded: RuntimeManifest,
  device: EmbeddingDevice,
): Promise<FeatureExtractionPipeline> {
  configureThreads();
  return pipeline("feature-extraction", loaded.model.name, {
    dtype: parseDtype(loaded.model.dtype),
    device,
    progress_callback: reportDownload,
  });
}

async function releaseExtractor(): Promise<void> {
  const old = extractor;
  extractor = null;
  extractorDevice = null;
  if (old !== null) await old.dispose();
}

async function loadExtractor(
  loaded: RuntimeManifest,
  wanted: EmbeddingDevice,
  choice: DeviceChoice,
): Promise<void> {
  try {
    extractor = await createExtractor(loaded, wanted);
    extractorDevice = wanted;
  } catch (err) {
    if (choice.device !== "auto" || wanted !== "webgpu") throw err;
    report("model", "The graphics card did not work, using the processor", null);
    extractor = await createExtractor(loaded, "wasm");
    extractorDevice = "wasm";
  }
}

async function ensureExtractor(
  choice: DeviceChoice,
): Promise<FeatureExtractionPipeline> {
  if (manifest === null) throw new Error("Runtime manifest is not loaded");
  const wanted = await resolveDevice(choice);
  if (extractor !== null && extractorDevice === wanted) return extractor;
  await releaseExtractor();
  report("model", "Loading the language model", null);
  await loadExtractor(manifest, wanted, choice);
  if (extractor === null) throw new Error("The language model did not load");
  return extractor;
}

async function isModelCached(): Promise<boolean> {
  if (extractor !== null) return true;
  if (manifest === null) return false;
  try {
    return await ModelRegistry.is_cached(manifest.model.name, {
      dtype: parseDtype(manifest.model.dtype),
    });
  } catch {
    return false;
  }
}

async function postStatus(): Promise<void> {
  const status: EngineStatus = {
    threads: THREADS,
    isolated: self.crossOriginIsolated,
    webgpu: await hasWebGpuAdapter(),
    modelCached: await isModelCached(),
    modelDevice: extractorDevice,
  };
  post({ type: "status", status });
}

async function embedAll(
  texts: string[],
  model: FeatureExtractionPipeline,
  onBatch: (batch: BatchReport) => void,
): Promise<{ vectors: Float32Array; dim: number }> {
  const order = lengthOrder(texts);
  const costs = texts.map(passageCost);
  const totalCost = costs.reduce((sum, cost) => sum + cost, 0);
  let vectors = new Float32Array(0);
  let dim = 0;
  let doneCost = 0;
  const started = performance.now();
  for (let start = 0; start < order.length; start += EMBED_BATCH_SIZE) {
    const indices = order.slice(start, start + EMBED_BATCH_SIZE);
    const tensor = await model(
      indices.map((i) => texts[i]),
      { pooling: "mean", normalize: true },
    );
    const rows = tensor.data;
    if (!(rows instanceof Float32Array)) {
      throw new Error(`Unexpected embedding type: ${tensor.type}`);
    }
    if (dim === 0) {
      dim = tensor.dims[1];
      vectors = new Float32Array(texts.length * dim);
    }
    indices.forEach((textIndex, row) => {
      vectors.set(rows.subarray(row * dim, (row + 1) * dim), textIndex * dim);
      doneCost += costs[textIndex];
    });
    const fraction = doneCost / totalCost;
    const elapsed = (performance.now() - started) / 1000;
    onBatch({
      done: start + indices.length,
      total: texts.length,
      fraction,
      etaSeconds:
        elapsed >= MIN_ETA_ELAPSED_SECONDS && fraction > 0
          ? (elapsed * (1 - fraction)) / fraction
          : null,
    });
  }
  return { vectors, dim };
}

function estimate(
  source: string[],
  target: string[],
  maxSize: number,
): OverlapEstimate {
  const overlaps = callPyJson<string[]>(
    "overlaps",
    JSON.stringify(source),
    JSON.stringify(target),
    maxSize,
  );
  return { count: overlaps.length, speed: speedSamples(overlaps) };
}

async function align(
  source: string[],
  target: string[],
  maxSize: number,
  choice: DeviceChoice,
): Promise<AlignOutput> {
  report("prepare", "Preparing the sentences", null);
  const sourceJson = JSON.stringify(source);
  const targetJson = JSON.stringify(target);
  const overlaps = callPyJson<string[]>("overlaps", sourceJson, targetJson, maxSize);
  const model = await ensureExtractor(choice);
  await postStatus();
  const embedStarted = performance.now();
  const { vectors, dim } = await embedAll(overlaps, model, (batch) =>
    report("embed", "Analysing sentences", batch.fraction, batch),
  );
  const embedSeconds = (performance.now() - embedStarted) / 1000;
  report("match", "Matching sentences", null);
  const pairs = callPyJson<Pair[]>(
    "align",
    sourceJson,
    targetJson,
    JSON.stringify(overlaps),
    vectors,
    dim,
    maxSize,
  );
  return {
    pairs,
    passages: overlaps.length,
    embedSeconds,
    device: extractorDevice ?? "wasm",
  };
}

async function loadModel(choice: DeviceChoice): Promise<null> {
  await ensureExtractor(choice);
  await postStatus();
  return null;
}

function deviceName(device: EmbeddingDevice): string {
  return device === "wasm" ? "processor" : "graphics card";
}

async function measureDevice(
  device: EmbeddingDevice,
  speed: SpeedSamples,
): Promise<DeviceSpeed> {
  const model = await ensureExtractor({ device, autoDevice: device });
  const detail = `Testing the ${deviceName(device)}`;
  const options = { pooling: "mean", normalize: true } as const;
  report("speed", detail, null);
  await model(speed.samples[0].texts.slice(0, SPEED_WARMUP_SIZE), options);
  const timings: BatchTiming[] = [];
  for (const [done, sample] of speed.samples.entries()) {
    const started = performance.now();
    await model(sample.texts, options);
    timings.push({
      position: sample.position,
      size: sample.texts.length,
      seconds: (performance.now() - started) / 1000,
    });
    report("speed", detail, (done + 1) / speed.samples.length);
  }
  return { passages: speed.passages, timings };
}

async function measureWebGpu(speed: SpeedSamples): Promise<DeviceSpeed | null> {
  if (!(await hasWebGpuAdapter())) return null;
  try {
    return await measureDevice("webgpu", speed);
  } catch {
    return null;
  }
}

async function speedTest(speed: SpeedSamples): Promise<SpeedResult> {
  if (speed.samples.length === 0) {
    throw new Error("There is nothing to test the speed with");
  }
  const webgpu = await measureWebGpu(speed);
  const wasm = await measureDevice("wasm", speed);
  await postStatus();
  return { wasm, webgpu, threads: THREADS };
}

function extractBook(
  bytes: Uint8Array,
  filename: string,
  language: string,
  autoClean: boolean,
): ExtractedBook {
  const dot = filename.lastIndexOf(".");
  const extension = dot >= 0 ? filename.slice(dot).toLowerCase() : "";
  const py = requirePyodide();
  const path = `${WHEEL_DIRECTORY}/upload-${uploadCounter++}${extension}`;
  py.FS.writeFile(path, bytes);
  try {
    return callPyJson<ExtractedBook>("extract_book", path, language, autoClean);
  } finally {
    py.FS.unlink(path);
  }
}

function buildEpub(
  pairs: Pair[],
  sourceSentences: string[],
  request: BookRequest,
): Uint8Array<ArrayBuffer> {
  return callPyBytes(
    "build_epub",
    JSON.stringify(pairs),
    JSON.stringify(sourceSentences),
    JSON.stringify(request),
  );
}

function saveProject(project: ProjectFile): Uint8Array<ArrayBuffer> {
  return callPyBytes("save_project", JSON.stringify(project));
}

function openProject(bytes: Uint8Array): ProjectFile {
  return callPyJson<ProjectFile>("open_project", bytes);
}

interface Handled {
  data: Results[keyof Results];
  transfer: Transferable[];
}

async function handle(request: Request): Promise<Handled> {
  if (request.method === "boot") {
    bootPromise ??= boot(request.baseUrl);
    await bootPromise;
    await postStatus();
    return { data: null, transfer: [] };
  }
  await ensureBooted();
  switch (request.method) {
    case "extractBook":
      return {
        data: extractBook(
          request.bytes,
          request.filename,
          request.language,
          request.autoClean,
        ),
        transfer: [],
      };
    case "estimate":
      return {
        data: estimate(request.source, request.target, request.maxSize),
        transfer: [],
      };
    case "loadModel":
      return { data: await loadModel(request), transfer: [] };
    case "speedTest":
      return { data: await speedTest(request.speed), transfer: [] };
    case "align": {
      const output = await align(
        request.source,
        request.target,
        request.maxSize,
        request,
      );
      await postStatus();
      return { data: output, transfer: [] };
    }
    case "buildEpub": {
      const data = buildEpub(
        request.pairs,
        request.sourceSentences,
        request.request,
      );
      return { data, transfer: [data.buffer] };
    }
    case "alignmentJson": {
      const data = callPyBytes("alignment_json", JSON.stringify(request.pairs));
      return { data, transfer: [data.buffer] };
    }
    case "saveProject": {
      const data = saveProject(request.project);
      return { data, transfer: [data.buffer] };
    }
    case "openProject":
      return { data: openProject(request.bytes), transfer: [] };
  }
}

self.onmessage = async (event: MessageEvent<RequestEnvelope>) => {
  const { id, request } = event.data;
  try {
    const { data, transfer } = await handle(request);
    post({ type: "result", id, data }, transfer);
  } catch (err) {
    post({ type: "error", id, error: pythonErrorText(err) });
  }
};
