import { REPO, REVISION, type ByteProgress, type StressFiles } from "./loader";

const CACHE_NAME = "bibooks-stress-v1";
const HOST = "https://huggingface.co";

function fileUrl(path: string): string {
  return `${HOST}/${REPO}/resolve/${REVISION}/${path}`;
}

async function openCache(): Promise<Cache | null> {
  try {
    return await caches.open(CACHE_NAME);
  } catch {
    return null;
  }
}

async function readCached(cache: Cache | null, url: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (cache === null) return null;
  try {
    const hit = await cache.match(url);
    return hit === undefined ? null : new Uint8Array(await hit.arrayBuffer());
  } catch {
    return null;
  }
}

async function storeCached(cache: Cache | null, url: string, bytes: Uint8Array<ArrayBuffer>) {
  if (cache === null) return;
  try {
    await cache.put(url, new Response(bytes));
  } catch (err) {
    console.warn("Could not save a stress mark file for later", err);
  }
}

async function download(url: string, onProgress: ByteProgress): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(url);
  if (!response.ok || response.body === null) {
    throw new Error(`Failed to fetch ${url} (${response.status})`);
  }
  const total = Number(response.headers.get("content-length")) || 0;
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(loaded, total);
  }
  const bytes = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

async function readBytes(path: string, onProgress: ByteProgress): Promise<Uint8Array<ArrayBuffer>> {
  const url = fileUrl(path);
  const cache = await openCache();
  const cached = await readCached(cache, url);
  if (cached !== null) {
    onProgress(cached.length, cached.length);
    return cached;
  }
  const bytes = await download(url, onProgress);
  await storeCached(cache, url, bytes);
  return bytes;
}

export const BROWSER_FILES: StressFiles = {
  modelRoot: REPO,
  device: "wasm",
  readBytes,
};
