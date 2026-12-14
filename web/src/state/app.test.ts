import { describe, expect, it } from "vitest";
import type { ExtractedBook } from "../engine/protocol";
import { LANGUAGES, normalizeLanguageCode, searchLanguages } from "../languages";
import {
  type AppState,
  appReducer,
  createInitialState,
  stepBlocker,
} from "./app";
import { deleteSentences } from "./cleanup";
import {
  basisText,
  estimateSeconds,
  formatDuration,
  showsCommandLineHint,
} from "./estimate";
import { checkFileName, makeInput } from "./files";

const BOOK: ExtractedBook = {
  sentences: ["One.", "Two.", "Three."],
  chapter_starts: [{ sentence_index: 0, title: "One" }],
  removed_sentences: 5,
  metadata: {
    title: "Tiny",
    author: "Me",
    language: "de-AT",
    date: "1892-10-14",
    publisher: null,
    description: null,
    cover_media_type: null,
    cover_base64: null,
    gutenberg: false,
  },
};

function read(state: AppState, side: "source" | "target"): AppState {
  return appReducer(state, { type: "readDone", side, book: BOOK });
}

describe("app reducer", () => {
  it("prefills the target language from the browser and leaves the source empty", () => {
    const state = createInitialState("de-DE");
    expect(state.source.language).toBe("");
    expect(state.target.language).toBe("de");
  });

  it("uses the EPUB language until the user picks one", () => {
    const state = read(createInitialState("en-US"), "source");
    expect(state.source.language).toBe("de");
    let picked = appReducer(state, { type: "setLanguage", side: "source", language: "fr" });
    picked = read(picked, "source");
    expect(picked.source.language).toBe("fr");
  });

  it("keeps edits in history and clears the alignment when text changes", () => {
    let state = read(createInitialState("en"), "source");
    state = { ...state, align: { status: "done", error: null } };
    const edited = deleteSentences(state.source.history.present, [1]);
    state = appReducer(state, {
      type: "edit",
      side: "source",
      action: { type: "commit", next: edited },
    });
    expect(state.source.history.present.sentences).toEqual(["One.", "Three."]);
    expect(state.align.status).toBe("idle");
    state = appReducer(state, { type: "edit", side: "source", action: { type: "undo" } });
    expect(state.source.history.present.sentences).toHaveLength(3);
  });

  it("stores the original text of pasted input and sentences for EPUBs", () => {
    let state = createInitialState("en");
    state = appReducer(state, { type: "setMode", side: "source", mode: "paste" });
    state = appReducer(state, { type: "setPasted", side: "source", text: "Hello there." });
    state = read(state, "source");
    expect(state.source.originalText).toBe("Hello there.");

    state = appReducer(state, {
      type: "setFile",
      side: "target",
      input: makeInput("book.epub", new Uint8Array([1])),
    });
    state = read(state, "target");
    expect(state.target.originalText).toBe("One.\nTwo.\nThree.");
  });
});

describe("restored texts", () => {
  it("survive switching the input mode, but not choosing another file", () => {
    let state = read(createInitialState("en"), "source");
    state = { ...state, source: { ...state.source, restoredName: "book.epub" } };
    state = appReducer(state, { type: "setMode", side: "source", mode: "paste" });
    expect(state.source.history.present.sentences).toHaveLength(3);
    state = appReducer(state, {
      type: "setFile",
      side: "source",
      input: makeInput("other.epub", new Uint8Array([1])),
    });
    expect(state.source.fileInput?.name).toBe("other.epub");
  });
});

describe("step blockers", () => {
  it("explains what is missing on the texts step", () => {
    const initial = createInitialState("en");
    expect(stepBlocker(initial, "texts")).toBe("Add the book you are reading");
    const source = read(initial, "source");
    expect(stepBlocker({ ...source, source: { ...source.source, language: "" } }, "texts")).toBe(
      "Choose the language of the book you are reading",
    );
    expect(stepBlocker(source, "texts")).toBe("Add the translation");
    expect(stepBlocker(read(source, "target"), "texts")).toBeNull();
  });
});

describe("helpers", () => {
  it("normalizes language codes and searches by name or code", () => {
    expect(normalizeLanguageCode("en-GB")).toBe("en");
    expect(normalizeLanguageCode("xx")).toBe("");
    expect(searchLanguages("ger")[0].code).toBe("de");
    expect(searchLanguages("ru")[0].code).toBe("ru");
    expect(new Set(LANGUAGES.map((l) => l.code)).size).toBe(LANGUAGES.length);
  });

  it("rejects PDFs with a plain message", () => {
    expect(checkFileName("book.PDF")).toMatch(/Calibre/);
    expect(checkFileName("book.epub")).toBeNull();
    expect(checkFileName("book.docx")).not.toBeNull();
  });

  it("estimates time from the measured or default rate", () => {
    const single = estimateSeconds(8000, null, "auto", 1);
    expect(single.seconds).toBe(1000);
    expect(showsCommandLineHint(single)).toBe(true);
    const threaded = estimateSeconds(20000, null, "auto", 8);
    expect(formatDuration(threaded.seconds)).toBe("about 8 minutes");
    const timings = [0.125, 0.375, 0.625, 0.875].map((position) => ({
      position,
      size: 64,
      seconds: 1.28,
    }));
    const speed = {
      wasm: { passages: 6000, timings },
      webgpu: null,
      threads: 8,
      origin: "texts",
    } as const;
    const measured = estimateSeconds(6000, speed, "auto", 8);
    expect(measured.basis).toBe("test");
    expect(measured.seconds).toBeCloseTo(120);
  });

  it("only calls a speed test yours when it measured the current texts", () => {
    const timings = [0.125, 0.375, 0.625, 0.875].map((position) => ({
      position,
      size: 64,
      seconds: 1.28,
    }));
    const speed = {
      wasm: { passages: 6000, timings },
      webgpu: null,
      threads: 8,
      origin: "texts",
    } as const;
    expect(estimateSeconds(7000, speed, "auto", 8).basis).toBe("sample");
    const builtin = { ...speed, origin: "builtin" } as const;
    expect(estimateSeconds(6000, builtin, "auto", 8).basis).toBe("sample");
    expect(basisText("sample")).toMatch(/sample text/);
  });

  it("prefers the rate achieved in the last run on the same device", () => {
    const last = { device: "wasm", rate: 50 } as const;
    expect(estimateSeconds(5000, null, "auto", 8, last)).toEqual({
      seconds: 100,
      basis: "run",
    });
    const other = { device: "webgpu", rate: 50 } as const;
    expect(estimateSeconds(5000, null, "auto", 8, other).basis).toBe("guess");
  });
});
