import type { ChapterStart, Layout, ProjectFile } from "../state/project";

export type Device = "auto" | "webgpu" | "wasm";
export type EmbeddingDevice = "webgpu" | "wasm";

export interface Pair {
  source_indices: number[];
  target_indices: number[];
  source_text: string;
  target_text: string;
  score: number;
  source_display: string | null;
}

export interface BookRequest {
  title: string;
  author: string;
  source_language: string;
  target_language: string;
  chapter_regex: string | null;
  layout: Layout;
  year: string | null;
  publisher: string | null;
  description: string | null;
  cover_media_type: string | null;
  cover_base64: string | null;
  chapter_starts: ChapterStart[];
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
}

export interface ExtractedBook {
  sentences: string[];
  chapter_starts: ChapterStart[];
  metadata: BookMetadata;
  removed_sentences: number;
}

export interface RuntimeManifest {
  pyodideVersion: string;
  bibooksWheel: string;
  vecalignWheel: string;
  model: { name: string; dtype: string };
}

export type ProgressKind =
  | "boot"
  | "prepare"
  | "model"
  | "embed"
  | "match"
  | "speed";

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

export type Request =
  | { method: "boot"; baseUrl: string }
  | {
      method: "extractBook";
      bytes: Uint8Array;
      filename: string;
      language: string;
      autoClean: boolean;
    }
  | { method: "estimate"; source: string[]; target: string[]; maxSize: number }
  | { method: "loadModel"; device: Device; autoDevice: EmbeddingDevice }
  | { method: "speedTest"; speed: SpeedSamples }
  | {
      method: "align";
      source: string[];
      target: string[];
      maxSize: number;
      device: Device;
      autoDevice: EmbeddingDevice;
    }
  | {
      method: "buildEpub";
      pairs: Pair[];
      sourceSentences: string[];
      request: BookRequest;
    }
  | { method: "alignmentJson"; pairs: Pair[] }
  | { method: "saveProject"; project: ProjectFile }
  | { method: "openProject"; bytes: Uint8Array };

export type Method = Request["method"];

export interface Results {
  boot: null;
  extractBook: ExtractedBook;
  estimate: OverlapEstimate;
  loadModel: null;
  speedTest: SpeedResult;
  align: AlignOutput;
  buildEpub: Uint8Array<ArrayBuffer>;
  alignmentJson: Uint8Array<ArrayBuffer>;
  saveProject: Uint8Array<ArrayBuffer>;
  openProject: ProjectFile;
}

export interface RequestEnvelope {
  id: number;
  request: Request;
}

export type WorkerMessage =
  | { type: "progress"; progress: Progress }
  | { type: "status"; status: EngineStatus }
  | { type: "result"; id: number; data: unknown }
  | { type: "error"; id: number; error: string };
