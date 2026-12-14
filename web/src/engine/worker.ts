import {
  type DataType,
  type FeatureExtractionPipeline,
  type ProgressInfo,
  env,
  pipeline,
} from "@huggingface/transformers";
import bootstrapPy from "./bootstrap.py?raw";
import type {
  BookRequest,
  Device,
  Pair,
  Progress,
  ProgressKind,
  Request,
  RequestEnvelope,
  Results,
  RuntimeManifest,
  WorkerMessage,
} from "./protocol";

interface PyodideInstance {
  loadPackage(packages: string | string[]): Promise<void>;
  runPythonAsync(code: string): Promise<unknown>;
  globals: { get(key: string): unknown };
  FS: { writeFile(path: string, data: Uint8Array): void };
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

type PyCallable = (...args: unknown[]) => unknown;

type EmbeddingDevice = "webgpu" | "wasm";

env.allowLocalModels = false;

const EMBED_BATCH_SIZE = 64;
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

let pyodide: PyodideInstance | null = null;
let bootPromise: Promise<void> | null = null;
let manifest: RuntimeManifest | null = null;
let extractor: FeatureExtractionPipeline | null = null;
let extractorDevice: EmbeddingDevice | null = null;
let uploadCounter = 0;
const pyFunctions = new Map<string, PyCallable>();

function post(message: WorkerMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

function report(
  kind: ProgressKind,
  label: string,
  percent: number,
  etaSeconds: number | null = null,
): void {
  const progress: Progress = { kind, label, percent, etaSeconds };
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
  report("boot", "Fetching runtime manifest", 3);
  const res = await fetch(new URL("runtime-manifest.json", baseUrl));
  if (!res.ok) {
    throw new Error(`Failed to load runtime-manifest.json (HTTP ${res.status})`);
  }
  const loaded = (await res.json()) as RuntimeManifest;
  manifest = loaded;
  const indexURL = `https://cdn.jsdelivr.net/pyodide/v${loaded.pyodideVersion}/full/`;
  installPyodideFetchCache(indexURL, `bibooks-pyodide-v${loaded.pyodideVersion}`);

  report("boot", "Loading the Python runtime", 10);
  const module = (await import(
    /* @vite-ignore */ `${indexURL}pyodide.mjs`
  )) as PyodideModule;
  const py = await module.loadPyodide({ indexURL });

  report("boot", "Loading numpy, jinja2, beautifulsoup4", 35);
  await py.loadPackage(PYODIDE_BROWSER_PACKAGES);

  report("boot", "Installing the alignment library", 55);
  await installWheel(py, new URL(loaded.vecalignWheel, baseUrl).href);

  report("boot", "Installing the sentence splitter", 70);
  await py.runPythonAsync(
    `import micropip\nawait micropip.install(${JSON.stringify(PYSBD_REQUIREMENT)})`,
  );

  report("boot", "Installing biBooks", 85);
  await installWheel(py, new URL(loaded.bibooksWheel, baseUrl).href);

  await py.runPythonAsync(bootstrapPy);
  pyodide = py;
  report("boot", "Ready", 100);
}

async function ensureBooted(): Promise<void> {
  if (bootPromise === null) throw new Error("Engine boot was never requested");
  await bootPromise;
}

interface GpuNavigator {
  gpu?: { requestAdapter(): Promise<object | null> };
}

async function hasWebGpuAdapter(): Promise<boolean> {
  const { gpu } = navigator as Navigator & GpuNavigator;
  if (gpu === undefined) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

async function pickDevice(device: Device): Promise<EmbeddingDevice> {
  if (device !== "auto") return device;
  return (await hasWebGpuAdapter()) ? "webgpu" : "wasm";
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
  report(
    "model",
    `Downloading the embedding model (${(info.loaded / 1e6).toFixed(0)} of ${(info.total / 1e6).toFixed(0)} MB)`,
    info.progress,
  );
}

function createExtractor(
  loaded: RuntimeManifest,
  device: EmbeddingDevice,
): Promise<FeatureExtractionPipeline> {
  return pipeline("feature-extraction", loaded.model.name, {
    dtype: parseDtype(loaded.model.dtype),
    device,
    progress_callback: reportDownload,
  });
}

async function ensureExtractor(device: Device): Promise<FeatureExtractionPipeline> {
  if (manifest === null) throw new Error("Runtime manifest is not loaded");
  if (extractor !== null && (device === "auto" || extractorDevice === device)) {
    return extractor;
  }
  const wanted = await pickDevice(device);
  report("model", "Loading the embedding model", 0);
  try {
    extractor = await createExtractor(manifest, wanted);
    extractorDevice = wanted;
  } catch (err) {
    if (device !== "auto" || wanted !== "webgpu") throw err;
    report("model", "WebGPU unavailable, using CPU", 0);
    extractor = await createExtractor(manifest, "wasm");
    extractorDevice = "wasm";
  }
  return extractor;
}

function formatEta(seconds: number): string {
  if (seconds < 90) return `${Math.max(1, Math.round(seconds))} s`;
  return `${Math.round(seconds / 60)} min`;
}

async function embedAll(
  texts: string[],
  model: FeatureExtractionPipeline,
): Promise<{ vectors: Float32Array; dim: number }> {
  const order = texts.map((_, i) => i).sort((a, b) => texts[a].length - texts[b].length);
  let vectors = new Float32Array(0);
  let dim = 0;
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
    });
    const done = start + indices.length;
    const elapsed = (performance.now() - started) / 1000;
    const eta = (elapsed / done) * (texts.length - done);
    report(
      "embed",
      `Embedding ${done.toLocaleString()} of ${texts.length.toLocaleString()} passages, about ${formatEta(eta)} left`,
      (100 * done) / texts.length,
      eta,
    );
  }
  return { vectors, dim };
}

async function align(
  source: string[],
  target: string[],
  maxSize: number,
  device: Device,
): Promise<Pair[]> {
  const sourceJson = JSON.stringify(source);
  const targetJson = JSON.stringify(target);
  const overlaps = callPyJson<string[]>("overlaps", sourceJson, targetJson, maxSize);
  const model = await ensureExtractor(device);
  const { vectors, dim } = await embedAll(overlaps, model);
  report("align", "Aligning sentences", 100);
  return callPyJson<Pair[]>(
    "align",
    sourceJson,
    targetJson,
    JSON.stringify(overlaps),
    vectors,
    dim,
    maxSize,
  );
}

function extract(bytes: Uint8Array, filename: string, language: string): string[] {
  const dot = filename.lastIndexOf(".");
  const extension = dot >= 0 ? filename.slice(dot).toLowerCase() : "";
  const path = `${WHEEL_DIRECTORY}/upload-${uploadCounter++}${extension}`;
  requirePyodide().FS.writeFile(path, bytes);
  return callPyJson<string[]>("extract", path, language);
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

interface Handled {
  data: Results[keyof Results];
  transfer: Transferable[];
}

async function handle(request: Request): Promise<Handled> {
  if (request.method === "boot") {
    bootPromise ??= boot(request.baseUrl);
    await bootPromise;
    return { data: null, transfer: [] };
  }
  await ensureBooted();
  switch (request.method) {
    case "extract":
      return {
        data: extract(request.bytes, request.filename, request.language),
        transfer: [],
      };
    case "clean":
      return {
        data: callPyJson<string[]>(
          "clean",
          JSON.stringify(request.sentences),
          request.skipStart,
          request.skipEnd,
          request.dropRegex,
        ),
        transfer: [],
      };
    case "align":
      return {
        data: await align(
          request.source,
          request.target,
          request.maxSize,
          request.device,
        ),
        transfer: [],
      };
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
