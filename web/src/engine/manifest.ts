import type { DataType } from "@huggingface/transformers";
import type { RuntimeManifest } from "./protocol";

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

export function parseDtype(value: string): DataType {
  const dtype = MODEL_DTYPES.find((candidate) => candidate === value);
  if (dtype === undefined) {
    throw new Error(`Unsupported model dtype in runtime manifest: ${value}`);
  }
  return dtype;
}

export function parseMaxTokens(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new Error(`Invalid model maxTokens in runtime manifest: ${String(value)}`);
  }
  return value;
}

export function tokenizerOptions(maxTokens: number) {
  return { padding: true, truncation: true, max_length: maxTokens } as const;
}

export async function fetchManifest(baseUrl: string): Promise<RuntimeManifest> {
  const res = await fetch(new URL("runtime-manifest.json", baseUrl));
  if (!res.ok) {
    throw new Error(`Failed to load runtime-manifest.json (HTTP ${res.status})`);
  }
  const loaded = (await res.json()) as RuntimeManifest;
  parseMaxTokens(loaded.model.maxTokens);
  return loaded;
}
