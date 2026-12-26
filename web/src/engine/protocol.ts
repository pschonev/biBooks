import type { ChapterStart, Layout, Mark, Notes, ProjectFile, TranslationOptions } from "../state/project";

export type Device = "auto" | "webgpu" | "wasm";
export type EmbeddingDevice = "webgpu" | "wasm";

export interface Pair {
  source_indices: number[];
  target_indices: number[];
  source_text: string;
  target_text: string;
  score: number;
  source_display: string | null;
  source_marks?: Mark[];
  target_marks?: Mark[];
}

export interface BookRequest {
  title: string;
  author: string;
  source_language: string;
  target_language: string;
  chapter_regex: string | null;
  layout: Layout;
  translation: TranslationOptions;
  join_short_pairs: boolean;
  year: string | null;
  publisher: string | null;
  description: string | null;
  cover_media_type: string | null;
  cover_base64: string | null;
  chapter_starts: ChapterStart[];
  target_chapter_starts: ChapterStart[];
  source_notes?: Notes;
  target_notes?: Notes;
}

export interface BookMetadata {
  title: string | null;
  author: string | null;
  language: string | null;
  date: string | null;
  publisher: string | null;
  description: string | null;
  cover_media_type: string | null;
  cover_base64: string | null;
  gutenberg: boolean;
}

export interface ExtractedBook {
  sentences: string[];
  chapter_starts: ChapterStart[];
  metadata: BookMetadata;
  removed_sentences: number;
  marks?: Mark[][];
  notes?: Notes;
}

export interface ModelInfo {
  name: string;
  dtype: string;
  maxTokens: number;
}

export interface RuntimeManifest {
  pyodideVersion: string;
  bibooksWheel: string;
  vecalignWheel: string;
  model: ModelInfo;
}

export type ProgressKind =
  | "boot"
  | "prepare"
  | "model"
  | "embed"
  | "match"
  | "speed"
  | "stressModel"
  | "stress";

export interface Progress {
  kind: ProgressKind;
  fraction: number | null;
  done: number;
  total: number;
  etaSeconds: number | null;
  detail: string;
}

export interface EngineStatus {
  threads: number;
  isolated: boolean;
  webgpu: boolean;
  modelCached: boolean;
  modelDevice: EmbeddingDevice | null;
}

export interface SpeedSample {
  position: number;
  texts: string[];
}

export interface SpeedSamples {
  passages: number;
  samples: SpeedSample[];
}

export interface BatchTiming {
  position: number;
  size: number;
  seconds: number;
}

export interface DeviceSpeed {
  passages: number;
  timings: BatchTiming[];
}

export interface SpeedResult {
  wasm: DeviceSpeed;
  webgpu: DeviceSpeed | null;
  threads: number;
}

export type SpeedOrigin = "texts" | "builtin";

export interface SpeedRecord extends SpeedResult {
  origin: SpeedOrigin;
}

export interface AchievedRate {
  device: EmbeddingDevice;
  rate: number;
}

export interface AlignOutput {
  pairs: Pair[];
  passages: number;
  embedSeconds: number;
  device: EmbeddingDevice;
}

export interface OverlapEstimate {
  count: number;
  speed: SpeedSamples;
}

export interface AlignParams {
  source: string[];
  target: string[];
  sourceStarts: number[];
  targetStarts: number[];
  maxSize: number;
  device: Device;
  autoDevice: EmbeddingDevice;
}

export interface ProbeResult {
  webgpu: boolean;
  modelCached: boolean;
}

export interface LoadResult {
  device: EmbeddingDevice;
}

export interface EmbedBatch {
  vectors: Float32Array<ArrayBuffer>;
  dim: number;
  seconds: number;
}

export interface DeviceChoice {
  device: Device;
  autoDevice: EmbeddingDevice;
}

export type PyRequest =
  | { method: "boot"; baseUrl: string }
  | {
      method: "extractBook";
      bytes: Uint8Array;
      filename: string;
      language: string;
      autoClean: boolean;
    }
  | { method: "estimate"; source: string[]; target: string[]; maxSize: number }
  | { method: "overlaps"; source: string[]; target: string[]; maxSize: number }
  | {
      method: "alignVectors";
      source: string[];
      target: string[];
      overlaps: string[];
      vectors: Float32Array;
      dim: number;
      maxSize: number;
      sourceStarts: number[];
      targetStarts: number[];
    }
  | {
      method: "buildEpub";
      pairs: Pair[];
      sourceSentences: string[];
      request: BookRequest;
    }
  | {
      method: "previewHtml";
      pairs: Pair[];
      sourceSentences: string[];
      request: BookRequest;
    }
  | { method: "alignmentJson"; pairs: Pair[] }
  | { method: "saveProject"; project: ProjectFile }
  | { method: "openProject"; bytes: Uint8Array };

export type PyMethod = PyRequest["method"];

export interface PyResults {
  boot: ModelInfo;
  extractBook: ExtractedBook;
  estimate: OverlapEstimate;
  overlaps: string[];
  alignVectors: Pair[];
  buildEpub: Uint8Array<ArrayBuffer>;
  previewHtml: string;
  alignmentJson: Uint8Array<ArrayBuffer>;
  saveProject: Uint8Array<ArrayBuffer>;
  openProject: ProjectFile;
}

export type EmbedRequest =
  | { method: "probe"; model: ModelInfo }
  | {
      method: "load";
      model: ModelInfo;
      device: EmbeddingDevice;
      fallback: boolean;
      threads: number;
    }
  | { method: "embed"; texts: string[] };

export interface EmbedResults {
  probe: ProbeResult;
  load: LoadResult;
  embed: EmbedBatch;
}

export type StressRequest =
  | { method: "load"; threads: number }
  | { method: "stress"; texts: string[] };

export interface StressResults {
  load: null;
  stress: string[];
}

type HiddenPyMethod = "overlaps" | "alignVectors";

export type Request =
  | Exclude<PyRequest, { method: HiddenPyMethod | "boot" }>
  | { method: "boot"; baseUrl: string }
  | { method: "loadModel"; device: Device; autoDevice: EmbeddingDevice }
  | { method: "speedTest"; speed: SpeedSamples }
  | { method: "addStress"; texts: string[] }
  | ({ method: "align" } & AlignParams);

export type Method = Request["method"];

export interface Results extends Omit<PyResults, HiddenPyMethod | "boot"> {
  boot: null;
  loadModel: null;
  speedTest: SpeedResult;
  addStress: string[];
  align: AlignOutput;
}

export interface RequestEnvelope<R> {
  id: number;
  request: R;
}

export type WorkerMessage =
  | { type: "progress"; progress: Progress }
  | { type: "result"; id: number; data: unknown }
  | { type: "error"; id: number; error: string };
