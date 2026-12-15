import { describe, expect, it } from "vitest";
import type { ExtractedBook } from "../engine/protocol";
import { isAutosaveRecord, makeAutosave, parseAutosave } from "./autosave";
import { appReducer, createInitialState } from "./app";
import { toProjectFile } from "./projectFile";

const BOOK: ExtractedBook = {
  sentences: ["One.", "Two."],
  chapter_starts: [],
  removed_sentences: 0,
  metadata: {
    title: "Tiny",
    author: null,
    language: "en",
    date: null,
    publisher: null,
    description: null,
    cover_media_type: null,
    cover_base64: null,
    gutenberg: false,
  },
};

function loaded() {
  let state = createInitialState("de");
  state = appReducer(state, { type: "readDone", side: "source", book: BOOK });
  return appReducer(state, { type: "readDone", side: "target", book: BOOK });
}

describe("autosave", () => {
  it("round-trips a project without an alignment", () => {
    const project = toProjectFile(loaded());
    const record = makeAutosave(project, 1000);
    expect(record.title).toBe("Tiny");
    expect(isAutosaveRecord(record)).toBe(true);
    expect(parseAutosave(record)).toEqual(project);
  });

  it("rejects damaged records", () => {
    expect(isAutosaveRecord({ savedAt: "x" })).toBe(false);
    expect(isAutosaveRecord(null)).toBe(false);
    const record = { savedAt: 1, title: "t", json: "{nope" };
    expect(parseAutosave(record)).toBeNull();
    expect(parseAutosave({ ...record, json: '{"version":2}' })).toBeNull();
  });

  it("rejects an alignment that does not fit the texts", () => {
    const project = toProjectFile(loaded());
    const broken = {
      ...project,
      alignment: [{ source: [0], target: [0], score: 0.1, manual: false, approved: false }],
    };
    expect(parseAutosave(makeAutosave(broken, 1))).toBeNull();
  });
});
