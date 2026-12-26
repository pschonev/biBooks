import type {
  AchievedRate,
  AlignOutput,
  BookMetadata,
  Device,
  DeviceSpeed,
  EmbeddingDevice,
  ExtractedBook,
  SpeedRecord,
  SpeedResult,
} from "../engine/protocol";
import { achievedRate } from "../engine/sampling";
import { pairsFromEngine, validateAlignment } from "./alignment";
import {
  type CoverChoice,
  type DetailsEdits,
  resolveDetails,
} from "./details";
import { makePastedInput, type SideInput } from "./files";
import {
  type History,
  type HistoryAction,
  createHistory,
  historyReducer,
} from "./history";
import { normalizeLanguageCode } from "../languages";
import { type LanguageSource, chooseLanguage } from "./language";
import type {
  Layout,
  ProjectFile,
  ProjectPair,
  ProjectSettings,
  ProjectSide,
  SideState,
  TranslationOptions,
} from "./project";
import { alignmentAfter } from "./remap";
import { restoreProject } from "./restore";

export type SideKey = "source" | "target";
export type InputMode = "file" | "paste";
export type ReadStatus = "empty" | "reading" | "ready" | "error";
export type AlignStatus = "idle" | "running" | "done" | "error";
export type StepId =
  | "texts"
  | "cleanup"
  | "align"
  | "review"
  | "details"
  | "download";

export interface SideData {
  mode: InputMode;
  fileInput: SideInput | null;
  restoredName: string | null;
  pasted: string;
  pastedInput: SideInput | null;
  language: string;
  languageTouched: boolean;
  languageSource: LanguageSource | null;
  autoClean: boolean;
  status: ReadStatus;
  error: string | null;
  removedSentences: number;
  metadata: BookMetadata | null;
  originalText: string;
  history: History<SideState>;
}

export interface AlignState {
  status: AlignStatus;
  error: string | null;
}

export type AlignmentHistory = History<ProjectPair[]>;

export interface AppState {
  step: StepId;
  source: SideData;
  target: SideData;
  settings: ProjectSettings;
  device: Device;
  speed: SpeedRecord | null;
  achieved: AchievedRate | null;
  align: AlignState;
  alignment: AlignmentHistory | null;
  details: DetailsEdits;
  cover: CoverChoice | null;
}

export type AppAction =
  | { type: "goto"; step: StepId }
  | { type: "setMode"; side: SideKey; mode: InputMode }
  | { type: "setFile"; side: SideKey; input: SideInput | null }
  | { type: "setPasted"; side: SideKey; text: string }
  | { type: "setLanguage"; side: SideKey; language: string }
  | {
      type: "languageDetected";
      side: SideKey;
      language: string;
      sentences: readonly string[];
    }
  | { type: "setAutoClean"; side: SideKey; value: boolean }
  | { type: "readStart"; side: SideKey }
  | { type: "readDone"; side: SideKey; book: ExtractedBook }
  | { type: "readFail"; side: SideKey; error: string }
  | { type: "edit"; side: SideKey; action: HistoryAction<SideState> }
  | { type: "setMaxSize"; value: number }
  | { type: "setDevice"; device: Device }
  | { type: "speed"; result: SpeedRecord }
  | { type: "alignStart" }
  | { type: "alignDone"; output: AlignOutput }
  | { type: "alignFail"; error: string }
  | { type: "alignCancel" }
  | { type: "alignEdit"; action: HistoryAction<ProjectPair[]> }
  | { type: "setDetails"; edits: DetailsEdits }
  | { type: "setCover"; choice: CoverChoice }
  | { type: "setLayout"; layout: Layout }
  | { type: "setTranslation"; options: TranslationOptions }
  | { type: "setStress"; value: boolean }
  | { type: "setJoinShortPairs"; value: boolean }
  | { type: "loadProject"; project: ProjectFile }
  | { type: "reset"; browserLanguage: string };

export const FALLBACK_LANGUAGE = "en";
export const DEFAULT_MAX_SIZE = 4;
export const MIN_MAX_SIZE = 2;
export const MAX_MAX_SIZE = 8;

export const STEP_ORDER: readonly StepId[] = [
  "texts",
  "cleanup",
  "align",
  "review",
  "details",
  "download",
];

const EMPTY_SIDE: SideState = {
  sentences: [],
  chapter_starts: [],
  cleanup: [],
  deleted: [],
};
const NO_ALIGNMENT: AlignState = { status: "idle", error: null };

function createSide(language: string): SideData {
  return {
    mode: "file",
    fileInput: null,
    restoredName: null,
    pasted: "",
    pastedInput: null,
    language,
    languageTouched: false,
    languageSource: null,
    autoClean: true,
    status: "empty",
    error: null,
    removedSentences: 0,
    metadata: null,
    originalText: "",
    history: createHistory(EMPTY_SIDE),
  };
}

export function createInitialState(browserLanguage: string): AppState {
  return {
    step: "texts",
    source: createSide(""),
    target: createSide(normalizeLanguageCode(browserLanguage)),
    settings: {
      layout: "alternating",
      translation: { marker: "numbered", custom: "" },
      max_alignment_size: DEFAULT_MAX_SIZE,
      chapter_regex: null,
      stress: false,
      join_short_pairs: false,
    },
    device: "auto",
    speed: null,
    achieved: null,
    align: NO_ALIGNMENT,
    alignment: null,
    details: {},
    cover: null,
  };
}

export function activeInput(side: SideData): SideInput | null {
  return side.mode === "file" ? side.fileInput : side.pastedInput;
}

export function sideSentences(side: SideData): string[] {
  return side.history.present.sentences;
}

export function chapterIndices(side: SideData): number[] {
  return side.history.present.chapter_starts.map((s) => s.sentence_index);
}

export function hasEdits(side: SideData): boolean {
  return side.history.past.length > 0 || side.history.future.length > 0;
}

export function hasManualEdits(alignment: AlignmentHistory | null): boolean {
  if (alignment === null) return false;
  return alignment.past.length > 0 || alignment.present.some((p) => p.manual);
}

export function autoDevice(speed: SpeedResult | null): EmbeddingDevice {
  if (speed === null || speed.webgpu === null) return "wasm";
  return secondsPerPassage(speed.webgpu) < secondsPerPassage(speed.wasm)
    ? "webgpu"
    : "wasm";
}

function secondsPerPassage(speed: DeviceSpeed): number {
  const size = speed.timings.reduce((sum, t) => sum + t.size, 0);
  const seconds = speed.timings.reduce((sum, t) => sum + t.seconds, 0);
  return size === 0 ? Number.POSITIVE_INFINITY : seconds / size;
}

function withoutLanguageEdits(details: DetailsEdits): DetailsEdits {
  const { sourceLanguage: _source, targetLanguage: _target, ...rest } = details;
  return rest;
}

function withoutAlignment(state: AppState): AppState {
  return { ...state, align: NO_ALIGNMENT, alignment: null };
}

function replaceSide(state: AppState, key: SideKey, side: SideData): AppState {
  return withoutAlignment({ ...state, [key]: side });
}

function resetText(side: SideData): SideData {
  return {
    ...side,
    status: "empty",
    error: null,
    removedSentences: 0,
    metadata: null,
    originalText: "",
    restoredName: null,
    history: createHistory(EMPTY_SIDE),
  };
}

function forgetLanguageSource(side: SideData): SideData {
  return side.languageTouched ? side : { ...side, languageSource: null };
}

function withInput(side: SideData): SideData {
  const restored = side.restoredName !== null;
  return activeInput(side) === null && !restored ? resetText(side) : side;
}

function metadataLanguage(book: ExtractedBook): string {
  return normalizeLanguageCode(book.metadata.language);
}

function applyDetectedLanguage(
  side: SideData,
  language: string,
  sentences: readonly string[],
): SideData {
  if (side.status !== "ready" || sentences !== side.history.present.sentences) {
    return side;
  }
  const choice = chooseLanguage({
    touched: side.languageTouched,
    current: { language: side.language, source: side.languageSource },
    metadata: "",
    detected: language,
  });
  if (choice.language === side.language && choice.source === side.languageSource) {
    return side;
  }
  return { ...side, language: choice.language, languageSource: choice.source };
}

function finishReading(side: SideData, book: ExtractedBook): SideData {
  const input = activeInput(side);
  const choice = chooseLanguage({
    touched: side.languageTouched,
    current: { language: side.language, source: side.languageSource },
    metadata: metadataLanguage(book),
    detected: "",
  });
  return {
    ...side,
    language: choice.language,
    languageSource: choice.source,
    status: "ready",
    error: null,
    removedSentences: book.removed_sentences,
    metadata: book.metadata,
    originalText: input?.text ?? book.sentences.join("\n"),
    restoredName: null,
    history: createHistory({
      sentences: book.sentences,
      chapter_starts: book.chapter_starts,
      cleanup: [],
      deleted: [],
      marks: book.marks ?? [],
      notes: book.notes ?? {},
    }),
  };
}

function updateSide(
  state: AppState,
  key: SideKey,
  change: (side: SideData) => SideData,
): AppState {
  return replaceSide(state, key, change(state[key]));
}

function editSide(
  state: AppState,
  key: SideKey,
  action: HistoryAction<SideState>,
): AppState {
  const side = state[key];
  const history = historyReducer(side.history, action);
  if (history === side.history) return state;
  const edited = { ...state, [key]: { ...side, history } };
  if (history.present.sentences === side.history.present.sentences) return edited;
  return (
    remapAlignment(edited, key, side.history.present, action) ??
    withoutAlignment(edited)
  );
}

function remapAlignment(
  state: AppState,
  key: SideKey,
  before: SideState,
  action: HistoryAction<SideState>,
): AppState | null {
  if (action.type === "reset" || state.alignment === null) return null;
  const pairs = alignmentAfter(
    state.alignment.present,
    key,
    before,
    state[key].history.present,
  );
  if (pairs === null || pairs.length === 0) return null;
  const sourceCount = sideSentences(state.source).length;
  const targetCount = sideSentences(state.target).length;
  if (validateAlignment(pairs, sourceCount, targetCount) !== null) return null;
  return { ...state, alignment: createHistory(pairs) };
}

function editAlignment(
  state: AppState,
  action: HistoryAction<ProjectPair[]>,
): AppState {
  if (state.alignment === null) return state;
  const alignment = historyReducer(state.alignment, action);
  return alignment === state.alignment ? state : { ...state, alignment };
}

function loadProject(state: AppState, project: ProjectFile): AppState {
  const restored = restoreProject(project);
  return {
    ...state,
    step: restored.alignment === null ? "cleanup" : "review",
    source: restored.source,
    target: restored.target,
    settings: restored.settings,
    details: restored.details,
    cover: restored.cover,
    alignment: restored.alignment,
    align:
      restored.alignment === null
        ? NO_ALIGNMENT
        : { status: "done", error: null },
  };
}

function finishAlignment(state: AppState, output: AlignOutput): AppState {
  return {
    ...state,
    step: "review",
    align: { status: "done", error: null },
    alignment: createHistory(pairsFromEngine(output.pairs)),
    achieved: achievedRate(output) ?? state.achieved,
  };
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "goto":
      return { ...state, step: action.step };
    case "setMode":
      return updateSide(state, action.side, (side) =>
        withInput(
          action.mode === side.mode
            ? side
            : forgetLanguageSource({ ...side, mode: action.mode }),
        ),
      );
    case "setFile":
      return updateSide(state, action.side, (side) =>
        withInput(
          forgetLanguageSource({ ...side, fileInput: action.input, error: null }),
        ),
      );
    case "setPasted":
      return updateSide(state, action.side, (side) =>
        withInput(
          forgetLanguageSource({
            ...side,
            pasted: action.text,
            pastedInput:
              action.text.trim() === "" ? null : makePastedInput(action.text),
          }),
        ),
      );
    case "setLanguage":
      return updateSide(
        { ...state, details: withoutLanguageEdits(state.details) },
        action.side,
        (side) => ({
          ...side,
          language: action.language,
          languageTouched: true,
          languageSource: null,
        }),
      );
    case "languageDetected": {
      const side = state[action.side];
      const next = applyDetectedLanguage(side, action.language, action.sentences);
      return next === side ? state : { ...state, [action.side]: next };
    }
    case "setAutoClean":
      return updateSide(state, action.side, (side) => ({
        ...side,
        autoClean: action.value,
      }));
    case "readStart":
      return updateSide(state, action.side, (side) => ({
        ...side,
        status: "reading",
        error: null,
      }));
    case "readDone":
      return updateSide(state, action.side, (side) =>
        finishReading(side, action.book),
      );
    case "readFail":
      return updateSide(state, action.side, (side) => ({
        ...resetText(side),
        status: "error",
        error: action.error,
      }));
    case "edit":
      return editSide(state, action.side, action.action);
    case "setMaxSize":
      return {
        ...state,
        settings: {
          ...state.settings,
          max_alignment_size: Math.min(
            MAX_MAX_SIZE,
            Math.max(MIN_MAX_SIZE, Math.round(action.value) || MIN_MAX_SIZE),
          ),
        },
      };
    case "setDevice":
      return { ...state, device: action.device };
    case "speed":
      return { ...state, speed: action.result };
    case "alignStart":
      return { ...state, align: { status: "running", error: null }, alignment: null };
    case "alignDone":
      return finishAlignment(state, action.output);
    case "alignFail":
      return {
        ...state,
        align: { status: "error", error: action.error },
        alignment: null,
      };
    case "alignCancel":
      return withoutAlignment(state);
    case "alignEdit":
      return editAlignment(state, action.action);
    case "setDetails":
      return { ...state, details: { ...state.details, ...action.edits } };
    case "setCover":
      return { ...state, cover: action.choice };
    case "setLayout":
      return {
        ...state,
        settings: { ...state.settings, layout: action.layout },
      };
    case "setTranslation":
      return {
        ...state,
        settings: { ...state.settings, translation: action.options },
      };
    case "setStress":
      return {
        ...state,
        settings: { ...state.settings, stress: action.value },
      };
    case "setJoinShortPairs":
      return {
        ...state,
        settings: { ...state.settings, join_short_pairs: action.value },
      };
    case "loadProject":
      return loadProject(state, action.project);
    case "reset":
      return {
        ...createInitialState(action.browserLanguage),
        device: state.device,
        speed: state.speed,
        achieved: state.achieved,
      };
  }
}

export function stepBlocker(state: AppState, step: StepId): string | null {
  switch (step) {
    case "texts":
      return textsBlocker(state);
    case "cleanup":
      return cleanupBlocker(state);
    case "align":
      return alignBlocker(state);
    case "review":
    case "download":
      return null;
    case "details":
      return detailsBlocker(state);
  }
}

function sideBlocker(
  side: SideData,
  noText: string,
  noLanguage: string,
): string | null {
  if (side.status === "reading") return "Reading your text, one moment";
  if (side.status === "error") return "Fix the problem shown above";
  if (sideSentences(side).length === 0) return noText;
  if (side.language === "") return noLanguage;
  return null;
}

function textsBlocker(state: AppState): string | null {
  return (
    sideBlocker(
      state.source,
      "Add the book you are reading",
      "Choose the language of the book you are reading",
    ) ??
    sideBlocker(
      state.target,
      "Add the translation",
      "Choose the language of the translation",
    )
  );
}

function cleanupBlocker(state: AppState): string | null {
  if (sideSentences(state.source).length === 0) {
    return "The book you are reading has no lines left";
  }
  if (sideSentences(state.target).length === 0) {
    return "The translation has no lines left";
  }
  return null;
}

function alignBlocker(state: AppState): string | null {
  if (state.align.status === "running") return "Matching is in progress";
  if (state.alignment === null) return "Start the matching first";
  return null;
}

function detailsBlocker(state: AppState): string | null {
  const details = resolveDetails(state.source, state.target, state.details);
  if (details.title.trim() === "") return "Give the book a title";
  if (details.sourceLanguage === "" || details.targetLanguage === "") {
    return "Choose both languages";
  }
  return null;
}

export function toProjectSide(side: SideData): ProjectSide {
  const input = activeInput(side);
  return {
    ...side.history.present,
    language: side.language,
    file_name: side.mode === "file" ? (input?.name ?? side.restoredName) : null,
    original_text: side.originalText,
  };
}
