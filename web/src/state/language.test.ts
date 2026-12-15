import { describe, expect, it } from "vitest";
import type { ExtractedBook } from "../engine/protocol";
import { appReducer, createInitialState } from "./app";
import { chooseLanguage, detectionSample, languageNote } from "./language";

const BOOK: ExtractedBook = {
  sentences: ["Eins.", "Zwei.", "Drei."],
  chapter_starts: [],
  removed_sentences: 0,
  metadata: {
    title: null,
    author: null,
    language: null,
    date: null,
    publisher: null,
    description: null,
    cover_media_type: null,
    cover_base64: null,
    gutenberg: false,
  },
};

describe("language detection in the reducer", () => {
  it("applies a detected language once and keeps the language untouched", () => {
    let state = createInitialState("en");
    state = appReducer(state, { type: "readDone", side: "source", book: BOOK });
    expect(state.source.languageSource).toBeNull();
    const { sentences } = state.source.history.present;
    state = appReducer(state, { type: "languageDetected", side: "source", language: "de", sentences });
    expect(state.source.language).toBe("de");
    expect(state.source.languageSource).toBe("detected");
    expect(state.source.languageTouched).toBe(false);
    state = appReducer(state, { type: "readDone", side: "source", book: BOOK });
    expect(state.source.language).toBe("de");
    expect(state.source.languageSource).toBe("detected");
  });

  it("ignores a detection for text that has changed since", () => {
    let state = createInitialState("en");
    state = appReducer(state, { type: "readDone", side: "source", book: BOOK });
    const next = appReducer(state, {
      type: "languageDetected",
      side: "source",
      language: "de",
      sentences: ["Old."],
    });
    expect(next).toBe(state);
  });

  it("does not override a language the user picked", () => {
    let state = createInitialState("en");
    state = appReducer(state, { type: "setLanguage", side: "source", language: "fr" });
    state = appReducer(state, { type: "readDone", side: "source", book: BOOK });
    const { sentences } = state.source.history.present;
    state = appReducer(state, { type: "languageDetected", side: "source", language: "de", sentences });
    expect(state.source.language).toBe("fr");
    expect(state.source.languageSource).toBeNull();
  });

  it("uses the book's metadata language before detection", () => {
    const book = { ...BOOK, metadata: { ...BOOK.metadata, language: "ru-RU" } };
    const state = appReducer(createInitialState("en"), { type: "readDone", side: "source", book });
    expect(state.source.language).toBe("ru");
    expect(state.source.languageSource).toBe("metadata");
  });
});

const NONE = { language: "", source: null } as const;

describe("chooseLanguage", () => {
  it("never overrides a language the user picked", () => {
    const current = { language: "fr", source: null } as const;
    expect(
      chooseLanguage({ touched: true, current, metadata: "de", detected: "ru" }),
    ).toEqual(current);
  });

  it("prefers the book's metadata over detection", () => {
    expect(
      chooseLanguage({ touched: false, current: NONE, metadata: "de", detected: "ru" }),
    ).toEqual({ language: "de", source: "metadata" });
  });

  it("uses the detected language without metadata", () => {
    expect(
      chooseLanguage({ touched: false, current: NONE, metadata: "", detected: "ru" }),
    ).toEqual({ language: "ru", source: "detected" });
  });

  it("keeps an earlier choice when nothing new is known", () => {
    const current = { language: "ru", source: "detected" } as const;
    expect(
      chooseLanguage({ touched: false, current, metadata: "", detected: "" }),
    ).toEqual(current);
  });

  it("keeps a prefilled language when nothing is known", () => {
    const current = { language: "en", source: null } as const;
    expect(
      chooseLanguage({ touched: false, current, metadata: "", detected: "" }),
    ).toEqual(current);
  });
});

describe("detectionSample", () => {
  it("skips the first sentences of long texts", () => {
    const sentences = Array.from({ length: 20 }, (_, i) => `S${i}`);
    expect(detectionSample(sentences).startsWith("S5 ")).toBe(true);
  });

  it("keeps short texts whole", () => {
    expect(detectionSample(["A.", "B."])).toBe("A. B.");
  });

  it("takes about 3000 characters from the middle", () => {
    const sentences = Array.from({ length: 2000 }, () => "word word.");
    const sample = detectionSample(sentences);
    expect(sample.length).toBe(3000);
  });
});

describe("languageNote", () => {
  it("explains where the language came from", () => {
    expect(languageNote("detected")).toBe("Detected from the text");
    expect(languageNote("metadata")).toBe("From the book's details");
    expect(languageNote(null)).toBeNull();
  });
});
