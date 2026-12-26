export type Layout = "alternating" | "side-by-side" | "footnotes";

export interface TranslationOptions {
  marker: "numbered" | "asterisk" | "diamond" | "invisible" | "custom";
  custom: string;
}

export type CleanupStep =
  | { type: "skip_start"; n: number }
  | { type: "skip_end"; n: number }
  | { type: "drop_regex"; pattern: string }
  | { type: "delete_sentences"; indices: number[] }
  | { type: "edit_sentence"; index: number; text: string }
  | { type: "merge_sentences"; index: number }
  | { type: "split_sentence"; index: number; at: number }
  | { type: "mark_chapter"; index: number; title: string }
  | { type: "unmark_chapter"; index: number; restored?: number }
  | { type: "restore_sentences"; indices: number[] }
  | { type: "title_chapter"; indices: number[]; title: string };

export type MarkKind =
  | "i"
  | "b"
  | "u"
  | "s"
  | "sc"
  | "sup"
  | "sub"
  | "br"
  | "note"
  | "p"
  | "h";

/** Formatting of a text, with offsets in code points as in Python. */
export type Mark = [kind: MarkKind, start: number, end: number, note: string | null];

export interface RichText {
  text: string;
  marks: Mark[];
}

export type Notes = Record<string, RichText[]>;

export interface ChapterStart {
  sentence_index: number;
  title: string;
  lines?: string[];
  line_marks?: Mark[][];
}

export interface DeletedLine {
  position: number;
  text: string;
  marks?: Mark[];
}

export interface SideState {
  sentences: string[];
  chapter_starts: ChapterStart[];
  cleanup: CleanupStep[];
  deleted: DeletedLine[];
  marks?: Mark[][];
  notes?: Notes;
}

export interface ProjectSide extends SideState {
  language: string;
  file_name: string | null;
  original_text: string;
}

export interface ProjectPair {
  source: number[];
  target: number[];
  score: number | null;
  manual: boolean;
  approved: boolean;
}

export interface ProjectMetadata {
  title: string;
  author: string | null;
  year: string | null;
  publisher: string | null;
  description: string | null;
  cover_media_type: string | null;
  cover_base64: string | null;
  source_language: string;
  target_language: string;
}

export interface ProjectSettings {
  layout: Layout;
  translation: TranslationOptions;
  max_alignment_size: number;
  chapter_regex: string | null;
  stress: boolean;
  join_short_pairs: boolean;
}

export interface ProjectFile {
  version: 1;
  metadata: ProjectMetadata;
  source: ProjectSide;
  target: ProjectSide;
  alignment: ProjectPair[];
  settings: ProjectSettings;
}
