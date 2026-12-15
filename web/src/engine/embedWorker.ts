import {
  type FeatureExtractionPipeline,
  ModelRegistry,
  type ProgressInfo,
  Tensor,
  env,
  mean_pooling,
  pipeline,
} from "@huggingface/transformers";
import { parseDtype, parseMaxTokens, tokenizerOptions } from "./manifest";
import { makeProgress } from "./progress";
import type {
  EmbedBatch,
  EmbedRequest,
  EmbedResults,
  EmbeddingDevice,
  LoadResult,
  ModelInfo,
  ProbeResult,
  RequestEnvelope,
  WorkerMessage,
} from "./protocol";

env.allowLocalModels = false;

let extractor: FeatureExtractionPipeline | null = null;
let maxTokens: number | null = null;
let webGpuProbe: Promise<boolean> | null = null;
let threadsConfigured = false;

interface Handled {
  data: EmbedResults[keyof EmbedResults];
  transfer: Transferable[];
}

function post(message: WorkerMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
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

async function isModelCached(model: ModelInfo): Promise<boolean> {
  try {
    return await ModelRegistry.is_cached(model.name, { dtype: parseDtype(model.dtype) });
  } catch {
    return false;
  }
}

async function probe(model: ModelInfo): Promise<ProbeResult> {
  return {
    webgpu: await hasWebGpuAdapter(),
    modelCached: await isModelCached(model),
  };
}

function reportDownload(info: ProgressInfo): void {
  if (info.status !== "progress_total") return;
  const progress = makeProgress(
    "model",
    "Downloading the language model",
    info.progress / 100,
    { done: info.loaded, total: info.total },
  );
  post({ type: "progress", progress });
}

function reportCacheLoad(info: ProgressInfo): void {
  if (info.status !== "progress_total") return;
  post({
    type: "progress",
    progress: makeProgress("model", "Loading the language model", info.progress / 100),
  });
}

function configureThreads(threads: number): void {
  if (threadsConfigured) return;
  const wasm = env.backends.onnx.wasm;
  if (wasm !== undefined) wasm.numThreads = threads;
  threadsConfigured = true;
}

async function createExtractor(
  model: ModelInfo,
  device: EmbeddingDevice,
): Promise<FeatureExtractionPipeline> {
  // transformers.js reports cache reads like downloads, so decide up front.
  const cached = await isModelCached(model);
  return pipeline("feature-extraction", model.name, {
    dtype: parseDtype(model.dtype),
    device,
    progress_callback: cached ? reportCacheLoad : reportDownload,
  });
}

async function release(): Promise<void> {
  const old = extractor;
  extractor = null;
  if (old !== null) await old.dispose();
}

async function load(
  model: ModelInfo,
  device: EmbeddingDevice,
  fallback: boolean,
  threads: number,
): Promise<LoadResult> {
  await release();
  configureThreads(threads);
  maxTokens = parseMaxTokens(model.maxTokens);
  try {
    extractor = await createExtractor(model, device);
    return { device };
  } catch (err) {
    if (!fallback || device !== "webgpu") throw err;
  }
  const message = makeProgress(
    "model",
    "The graphics card did not work, using the processor",
    null,
  );
  post({ type: "progress", progress: message });
  extractor = await createExtractor(model, "wasm");
  return { device: "wasm" };
}

function hiddenStates(outputs: unknown): Tensor {
  if (typeof outputs === "object" && outputs !== null) {
    for (const key of ["last_hidden_state", "logits", "token_embeddings"]) {
      const value: unknown = Reflect.get(outputs, key);
      if (value instanceof Tensor) return value;
    }
  }
  throw new Error("The language model returned no embeddings");
}

function disposeAll(values: Iterable<unknown>): void {
  for (const value of values) {
    if (value instanceof Tensor) value.dispose();
  }
}

async function embed(texts: string[]): Promise<EmbedBatch & { buffer: ArrayBuffer }> {
  if (extractor === null || maxTokens === null) {
    throw new Error("The language model is not loaded");
  }
  const started = performance.now();
  const inputs = extractor.tokenizer(texts, tokenizerOptions(maxTokens));
  const outputs: unknown = await extractor.model(inputs);
  const hidden = hiddenStates(outputs);
  const pooled = mean_pooling(hidden, inputs.attention_mask);
  const result = pooled.normalize(2, -1);
  const rows = result.data;
  if (!(rows instanceof Float32Array)) {
    throw new Error(`Unexpected embedding type: ${result.type}`);
  }
  const vectors = rows.slice();
  const dim = result.dims[1];
  disposeAll([
    ...Object.values(inputs),
    ...(typeof outputs === "object" && outputs !== null ? Object.values(outputs) : []),
    pooled,
    result,
  ]);
  const seconds = (performance.now() - started) / 1000;
  return { vectors, dim, seconds, buffer: vectors.buffer };
}

async function handle(request: EmbedRequest): Promise<Handled> {
  switch (request.method) {
    case "probe":
      return { data: await probe(request.model), transfer: [] };
    case "load":
      return {
        data: await load(request.model, request.device, request.fallback, request.threads),
        transfer: [],
      };
    case "embed": {
      const { buffer, ...batch } = await embed(request.texts);
      return { data: batch, transfer: [buffer] };
    }
  }
}

self.onmessage = async (event: MessageEvent<RequestEnvelope<EmbedRequest>>) => {
  const { id, request } = event.data;
  try {
    const { data, transfer } = await handle(request);
    post({ type: "result", id, data }, transfer);
  } catch (err) {
    post({ type: "error", id, error: errorText(err) });
  }
};
