import { env } from "@huggingface/transformers";
import { makeProgress } from "../engine/progress";
import type {
  RequestEnvelope,
  StressRequest,
  StressResults,
  WorkerMessage,
} from "../engine/protocol";
import { BROWSER_FILES } from "./browserFiles";
import { loadStressEngine } from "./loader";
import type { StressEngine } from "./models";
import { stressText } from "./pipeline";
import { plusToAcute } from "./postprocess";

env.allowLocalModels = false;

const DOWNLOAD_DETAIL = "Downloading the stress marks model";
const STRESS_DETAIL = "Adding stress marks";

let engine: StressEngine | null = null;
let loading: Promise<StressEngine> | null = null;
let threadsConfigured = false;

interface Handled {
  data: StressResults[keyof StressResults];
}

function post(message: WorkerMessage): void {
  self.postMessage(message);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function configureThreads(threads: number): void {
  if (threadsConfigured) return;
  const wasm = env.backends.onnx.wasm;
  if (wasm !== undefined) wasm.numThreads = threads;
  threadsConfigured = true;
}

function load(threads: number): Promise<StressEngine> {
  configureThreads(threads);
  loading ??= loadStressEngine(BROWSER_FILES, ({ loaded, total, fraction }) =>
    post({
      type: "progress",
      progress: makeProgress("stressModel", DOWNLOAD_DETAIL, fraction, {
        done: loaded,
        total,
      }),
    }),
  ).catch((err: unknown) => {
    loading = null;
    throw err;
  });
  return loading;
}

async function addStress(texts: string[]): Promise<string[]> {
  if (engine === null) throw new Error("The stress marks model is not loaded");
  const results: string[] = [];
  for (const [index, text] of texts.entries()) {
    results.push(text.trim() === "" ? text : plusToAcute(await stressText(text, engine)));
    post({
      type: "progress",
      progress: makeProgress("stress", STRESS_DETAIL, (index + 1) / texts.length, {
        done: index + 1,
        total: texts.length,
      }),
    });
  }
  return results;
}

async function handle(request: StressRequest): Promise<Handled> {
  switch (request.method) {
    case "load":
      engine = await load(request.threads);
      return { data: null };
    case "stress":
      return { data: await addStress(request.texts) };
  }
}

self.onmessage = async (event: MessageEvent<RequestEnvelope<StressRequest>>) => {
  const { id, request } = event.data;
  try {
    const { data } = await handle(request);
    post({ type: "result", id, data });
  } catch (err) {
    post({ type: "error", id, error: errorText(err) });
  }
};
