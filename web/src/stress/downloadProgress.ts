export interface FileProgress {
  loaded: number;
  total: number;
}

export type FileProgressMap = ReadonlyMap<string, FileProgress>;

export interface DownloadSummary {
  loaded: number;
  total: number;
  fraction: number;
}

export const EXPECTED_BYTES: Readonly<Record<string, number>> = {
  "dictionary/accents_nn.json.gz": 850_000,
  "dictionary/omographs.json.gz": 220_000,
  "dictionary/yo_words.json.gz": 550_000,
  "dictionary/yo_homographs.json.gz": 6_000,
  "nn/nn_accent/model.onnx": 800_000,
  "nn/nn_omograph/tiny2/model.onnx": 10_500_000,
  "nn/nn_yo_homograph_resolver/model.onnx": 14_300_000,
};

export function withFileProgress(
  files: FileProgressMap,
  file: string,
  loaded: number,
  total: number,
): FileProgressMap {
  return new Map(files).set(file, { loaded, total });
}

export function summarizeDownload(
  files: FileProgressMap,
  expected: Readonly<Record<string, number>> = EXPECTED_BYTES,
): DownloadSummary {
  let loaded = 0;
  let total = 0;
  for (const [file, estimate] of Object.entries(expected)) {
    const seen = files.get(file);
    const size = seen !== undefined && seen.total > 0 ? seen.total : estimate;
    total += size;
    loaded += Math.min(size, seen?.loaded ?? 0);
  }
  return { loaded, total, fraction: total === 0 ? 0 : loaded / total };
}
