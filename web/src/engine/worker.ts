import type { ProjectFile } from "../state/project";
import bootstrapPy from "./bootstrap.py?raw";
import { fetchManifest } from "./manifest";
import { makeProgress } from "./progress";
import type {
  BookRequest,
  ExtractedBook,
  ModelInfo,
  OverlapEstimate,
  Pair,
  ProgressKind,
  PyRequest,
  PyResults,
  RequestEnvelope,
  WorkerMessage,
} from "./protocol";
import { speedSamples } from "./sampling";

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

interface Handled {
  data: PyResults[keyof PyResults];
  transfer: Transferable[];
}

type PyCallable = (...args: unknown[]) => unknown;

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
let bootPromise: Promise<ModelInfo> | null = null;
let uploadCounter = 0;
const pyFunctions = new Map<string, PyCallable>();

function post(message: WorkerMessage, transfer: Transferable[] = []): void {
  self.postMessage(message, { transfer });
}

function report(kind: ProgressKind, detail: string, fraction: number | null): void {
  post({ type: "progress", progress: makeProgress(kind, detail, fraction) });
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

async function boot(baseUrl: string): Promise<ModelInfo> {
  report("boot", "Fetching the runtime manifest", 0.03);
  const loaded = await fetchManifest(baseUrl);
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
  return loaded.model;
}

async function ensureBooted(): Promise<void> {
  if (bootPromise === null) throw new Error("Engine boot was never requested");
  await bootPromise;
}

function overlaps(source: string[], target: string[], maxSize: number): string[] {
  return callPyJson<string[]>(
    "overlaps",
    JSON.stringify(source),
    JSON.stringify(target),
    maxSize,
  );
}

function estimate(
  source: string[],
  target: string[],
  maxSize: number,
): OverlapEstimate {
  const texts = overlaps(source, target, maxSize);
  return { count: texts.length, speed: speedSamples(texts) };
}

function alignVectors(request: Extract<PyRequest, { method: "alignVectors" }>): Pair[] {
  return callPyJson<Pair[]>(
    "align",
    JSON.stringify(request.source),
    JSON.stringify(request.target),
    JSON.stringify(request.overlaps),
    request.vectors,
    request.dim,
    request.maxSize,
    JSON.stringify(request.sourceStarts),
    JSON.stringify(request.targetStarts),
  );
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

function previewHtml(
  pairs: Pair[],
  sourceSentences: string[],
  request: BookRequest,
): string {
  return callPyText(
    "preview_html",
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

async function handle(request: PyRequest): Promise<Handled> {
  if (request.method === "boot") {
    bootPromise ??= boot(request.baseUrl);
    return { data: await bootPromise, transfer: [] };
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
    case "overlaps":
      return {
        data: overlaps(request.source, request.target, request.maxSize),
        transfer: [],
      };
    case "alignVectors":
      return { data: alignVectors(request), transfer: [] };
    case "buildEpub": {
      const data = buildEpub(
        request.pairs,
        request.sourceSentences,
        request.request,
      );
      return { data, transfer: [data.buffer] };
    }
    case "previewHtml":
      return {
        data: previewHtml(request.pairs, request.sourceSentences, request.request),
        transfer: [],
      };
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

self.onmessage = async (event: MessageEvent<RequestEnvelope<PyRequest>>) => {
  const { id, request } = event.data;
  try {
    const { data, transfer } = await handle(request);
    post({ type: "result", id, data }, transfer);
  } catch (err) {
    post({ type: "error", id, error: pythonErrorText(err) });
  }
};
