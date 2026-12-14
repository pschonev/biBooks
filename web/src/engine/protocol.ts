export type Layout = "vertical" | "side-by-side";
export type Device = "auto" | "webgpu" | "wasm";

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
}

export interface RuntimeManifest {
  pyodideVersion: string;
  bibooksWheel: string;
  vecalignWheel: string;
  model: { name: string; dtype: string };
}

export type ProgressKind = "boot" | "model" | "embed" | "align";

export interface Progress {
  kind: ProgressKind;
  label: string;
  percent: number;
  etaSeconds: number | null;
}

export type Request =
  | { method: "boot"; baseUrl: string }
  | { method: "extract"; bytes: Uint8Array; filename: string; language: string }
  | {
      method: "clean";
      sentences: string[];
      skipStart: number;
      skipEnd: number;
      dropRegex: string | null;
    }
  | {
      method: "align";
      source: string[];
      target: string[];
      maxSize: number;
      device: Device;
    }
  | {
      method: "buildEpub";
      pairs: Pair[];
      sourceSentences: string[];
      request: BookRequest;
    }
  | { method: "alignmentJson"; pairs: Pair[] };

export type Method = Request["method"];

export interface Results {
  boot: null;
  extract: string[];
  clean: string[];
  align: Pair[];
  buildEpub: Uint8Array<ArrayBuffer>;
  alignmentJson: Uint8Array<ArrayBuffer>;
}

export interface RequestEnvelope {
  id: number;
  request: Request;
}

export type WorkerMessage =
  | { type: "progress"; progress: Progress }
  | { type: "result"; id: number; data: unknown }
  | { type: "error"; id: number; error: string };
