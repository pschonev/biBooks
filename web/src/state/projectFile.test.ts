import { describe, expect, it } from "vitest";
import type { AlignOutput, ExtractedBook } from "../engine/protocol";
import { moveToPrevious, setApproved } from "./alignment";
import {
  type AppState,
  appReducer,
  createInitialState,
  stepBlocker,
} from "./app";
import {
  deleteSentences,
  editSentence,
  markChapter,
  mergeSentences,
  restoreDeleted,
  titleToChapter,
  unmarkChapter,
} from "./cleanup";
import { checkCoverFile, coverMediaType } from "./details";
import { BAD_PROJECT_MESSAGE, friendlyError } from "./errors";
import { toBookRequest, toProjectFile } from "./projectFile";
import { restoreProject } from "./restore";

const BOOK: ExtractedBook = {
  sentences: ["One.", "Two.", "Three.", "Four."],
  chapter_starts: [{ sentence_index: 0, title: "Start" }],
  removed_sentences: 0,
  metadata: {
    title: "Tiny Book",
    author: "A. Writer",
    language: "en",
    date: "1892-10-14",
    publisher: "Press",
    description: "About things.",
    cover_media_type: "image/png",
    cover_base64: "AAAA",
    gutenberg: false,
  },
};

const OUTPUT: AlignOutput = {
  pairs: [
    {
      source_indices: [0],
      target_indices: [0, 1],
      source_text: "",
      target_text: "",
      score: 0.2,
      source_display: null,
    },
    {
      source_indices: [1, 2],
      target_indices: [2],
      source_text: "",
      target_text: "",
      score: 0.4,
      source_display: null,
    },
    {
      source_indices: [3],
      target_indices: [],
      source_text: "",
      target_text: "",
      score: 0,
      source_display: null,
    },
  ],
  passages: 100,
  embedSeconds: 5,
  device: "wasm",
};

function aligned(): AppState {
  let state = createInitialState("de");
  state = appReducer(state, { type: "readDone", side: "source", book: BOOK });
  state = appReducer(state, {
    type: "readDone",
    side: "target",
    book: {
      ...BOOK,
      sentences: ["Eins.", "Zwei.", "Drei."],
      metadata: { ...BOOK.metadata, language: "de", cover_base64: null, cover_media_type: null },
    },
  });
  return appReducer(state, { type: "alignDone", output: OUTPUT });
}

describe("project file", () => {
  it("uses the field names of project.py", () => {
    const file = toProjectFile(aligned());
    expect(Object.keys(file).sort()).toEqual(
      ["alignment", "metadata", "settings", "source", "target", "version"],
    );
    expect(Object.keys(file.metadata).sort()).toEqual([
      "author",
      "cover_base64",
      "cover_media_type",
      "description",
      "publisher",
      "source_language",
      "target_language",
      "title",
      "year",
    ]);
    expect(Object.keys(file.source).sort()).toEqual([
      "chapter_starts",
      "cleanup",
      "deleted",
      "file_name",
      "language",
      "marks",
      "notes",
      "original_text",
      "sentences",
    ]);
    expect(Object.keys(file.alignment[0]).sort()).toEqual([
      "approved",
      "manual",
      "score",
      "source",
      "target",
    ]);
    expect(Object.keys(file.settings).sort()).toEqual([
      "chapter_regex",
      "join_short_pairs",
      "layout",
      "max_alignment_size",
      "stress",
      "translation",
    ]);
  });

  it("round-trips the join short pairs setting and defaults it for older files", () => {
    const state = appReducer(aligned(), { type: "setJoinShortPairs", value: true });
    const file = toProjectFile(state);
    expect(file.settings.join_short_pairs).toBe(true);
    const restored = appReducer(createInitialState("en"), {
      type: "loadProject",
      project: structuredClone(file),
    });
    expect(restored.settings.join_short_pairs).toBe(true);
    const { join_short_pairs: _join, ...older } = file.settings;
    const legacy = appReducer(createInitialState("en"), {
      type: "loadProject",
      project: { ...file, settings: older as typeof file.settings },
    });
    expect(legacy.settings.join_short_pairs).toBe(false);
  });

  it("round-trips the stress setting and defaults it for older files", () => {
    const state = appReducer(aligned(), { type: "setStress", value: true });
    const file = toProjectFile(state);
    expect(file.settings.stress).toBe(true);
    const restored = appReducer(createInitialState("en"), {
      type: "loadProject",
      project: structuredClone(file),
    });
    expect(restored.settings.stress).toBe(true);
    const { stress: _stress, ...older } = file.settings;
    const legacy = appReducer(createInitialState("en"), {
      type: "loadProject",
      project: { ...file, settings: older as typeof file.settings },
    });
    expect(legacy.settings.stress).toBe(false);
  });

  it("prefills the metadata from the source book, with the year only", () => {
    const { metadata } = toProjectFile(aligned());
    expect(metadata.title).toBe("Tiny Book");
    expect(metadata.author).toBe("A. Writer");
    expect(metadata.year).toBe("1892");
    expect(metadata.cover_media_type).toBe("image/png");
    expect(metadata.source_language).toBe("en");
    expect(metadata.target_language).toBe("de");
  });

  it("does not prefill the year of a Project Gutenberg book", () => {
    let state = createInitialState("de");
    state = appReducer(state, {
      type: "readDone",
      side: "source",
      book: { ...BOOK, metadata: { ...BOOK.metadata, gutenberg: true, date: "2005-08-17" } },
    });
    state = appReducer(state, { type: "readDone", side: "target", book: BOOK });
    expect(toProjectFile(state).metadata.year).toBeNull();
    state = appReducer(state, {
      type: "readDone",
      side: "source",
      book: BOOK,
    });
    expect(toProjectFile(state).metadata.year).toBe("1892");
    state = appReducer(state, { type: "setDetails", edits: { year: "1915" } });
    expect(toProjectFile(state).metadata.year).toBe("1915");
  });

  it("round-trips cleanup steps, manual pairs and the cover", () => {
    let state = aligned();
    const edited = markChapter(state.source.history.present, 2, "Chapter Two");
    state = appReducer(state, { type: "edit", side: "source", action: { type: "commit", next: edited } });
    state = appReducer(state, { type: "alignDone", output: OUTPUT });
    const pairs = state.alignment?.present ?? [];
    state = appReducer(state, {
      type: "alignEdit",
      action: { type: "commit", next: moveToPrevious(pairs, 1, "source") },
    });
    state = appReducer(state, { type: "setDetails", edits: { title: "Mein Buch", year: "" } });
    state = appReducer(state, { type: "setLayout", layout: "side-by-side" });

    const file = toProjectFile(state);
    expect(file.source.cleanup).toEqual([{ type: "mark_chapter", index: 2, title: "Chapter Two" }]);
    expect(file.alignment.some((p) => p.manual)).toBe(true);
    expect(file.metadata.year).toBeNull();

    const restored = appReducer(createInitialState("en"), {
      type: "loadProject",
      project: structuredClone(file),
    });
    expect(restored.step).toBe("review");
    expect(toProjectFile(restored)).toEqual(file);
    expect(restored.source.history.present.cleanup).toEqual(file.source.cleanup);
    expect(restored.alignment?.present).toEqual(file.alignment);
    expect(restored.settings.layout).toBe("side-by-side");
    expect(restored.cover).toEqual({ kind: "file", image: { mediaType: "image/png", base64: "AAAA" } });
  });

  it("keeps translation on tap when saving, reopening and building a book", () => {
    const state = appReducer(aligned(), { type: "setLayout", layout: "footnotes" });
    const file = toProjectFile(state);
    expect(file.settings.layout).toBe("footnotes");
    const restored = appReducer(createInitialState("en"), { type: "loadProject", project: file });
    expect(toBookRequest(restored).layout).toBe("footnotes");
    expect(restored.alignment?.present).toEqual(file.alignment);
  });

  it("remembers tap settings across layouts and project reloads", () => {
    let state = appReducer(aligned(), { type: "setLayout", layout: "footnotes" });
    expect(state.settings.translation).toEqual({ marker: "numbered", custom: "" });
    const options = { marker: "custom", custom: "§" } as const;
    state = appReducer(state, { type: "setTranslation", options });
    state = appReducer(state, { type: "setLayout", layout: "alternating" });
    state = appReducer(state, { type: "setLayout", layout: "footnotes" });
    const file = toProjectFile(state);
    const restored = appReducer(createInitialState("en"), { type: "loadProject", project: file });
    expect(toBookRequest(restored).translation).toEqual(options);
    const { translation: _translation, ...legacy } = file.settings;
    const older = restoreProject({ ...file, settings: legacy } as typeof file);
    expect(older.settings.translation).toEqual({ marker: "numbered", custom: "" });
  });

  it("restores the legacy layout name vertical as alternating", () => {
    const file = toProjectFile(aligned());
    const legacy = { ...file, settings: { ...file.settings, layout: "vertical" } };
    const restored = restoreProject(legacy as unknown as typeof file);
    expect(restored.settings.layout).toBe("alternating");
  });

  it("round-trips deleted lines and defaults them for older files", () => {
    let state = aligned();
    const deleted = deleteSentences(state.source.history.present, [1, 2]);
    state = appReducer(state, { type: "edit", side: "source", action: { type: "commit", next: deleted } });
    const file = toProjectFile(state);
    expect(file.source.deleted).toEqual([
      { position: 1, text: "Two." },
      { position: 1, text: "Three." },
    ]);
    expect(file.target.deleted).toEqual([]);

    const restored = appReducer(createInitialState("en"), {
      type: "loadProject",
      project: structuredClone(file),
    });
    expect(toProjectFile(restored)).toEqual(file);
    expect(restored.source.history.present.deleted).toEqual(file.source.deleted);

    const { deleted: _deleted, ...older } = file.source;
    const legacy = restoreProject({ ...file, source: older as typeof file.source });
    expect(legacy.source.history.present.deleted).toEqual([]);
  });

  it("round-trips chapter title lines and loads older files without them", () => {
    let state = aligned();
    const titled = titleToChapter(state.source.history.present, [0, 1], "Part One");
    state = appReducer(state, { type: "edit", side: "source", action: { type: "commit", next: titled } });
    expect(state.alignment).not.toBeNull();
    const file = toProjectFile(state);
    expect(file.source.deleted).toEqual([]);
    expect(file.source.cleanup).toEqual([
      { type: "title_chapter", indices: [0, 1], title: "Part One" },
    ]);
    expect(file.source.chapter_starts).toEqual([
      { sentence_index: 0, title: "Part One", lines: ["One.", "Two."] },
    ]);

    const restored = appReducer(createInitialState("en"), {
      type: "loadProject",
      project: structuredClone(file),
    });
    expect(toProjectFile(restored)).toEqual(file);

    const legacy = restoreProject({
      ...file,
      source: {
        ...file.source,
        chapter_starts: [{ sentence_index: 0, title: "Part One" }],
      },
    });
    const start = legacy.source.history.present.chapter_starts[0];
    expect(start.lines).toBeUndefined();
    const unmarked = unmarkChapter(legacy.source.history.present, 0);
    expect(unmarked.sentences).toEqual(legacy.source.history.present.sentences);
  });

  it("sends the chapter starts of both sides with the book request", () => {
    let state = aligned();
    const marked = markChapter(state.target.history.present, 1, "Zwei");
    state = appReducer(state, { type: "edit", side: "target", action: { type: "commit", next: marked } });
    const request = toBookRequest(state);
    expect(request.chapter_starts).toEqual(state.source.history.present.chapter_starts);
    expect(request.target_chapter_starts).toEqual(state.target.history.present.chapter_starts);
    expect(request.target_chapter_starts).toContainEqual({ sentence_index: 1, title: "Zwei" });
  });

  it("keeps the alignment when deleted lines are restored", () => {
    let state = aligned();
    const deleted = deleteSentences(state.source.history.present, [3]);
    state = appReducer(state, { type: "edit", side: "source", action: { type: "commit", next: deleted } });
    const restoredSide = restoreDeleted(state.source.history.present, [0]);
    state = appReducer(state, { type: "edit", side: "source", action: { type: "commit", next: restoredSide } });
    expect(state.source.history.present.sentences).toEqual(BOOK.sentences);
    expect(state.alignment?.present.map((p) => p.source)).toEqual([[0], [1, 2], [3]]);
    expect(state.alignment?.present[2]).toMatchObject({ target: [], manual: true });
  });

  it("keeps the alignment through undo and redo of a delete", () => {
    let state = aligned();
    const deleted = deleteSentences(state.source.history.present, [3]);
    state = appReducer(state, { type: "edit", side: "source", action: { type: "commit", next: deleted } });
    state = appReducer(state, { type: "edit", side: "source", action: { type: "undo" } });
    expect(state.alignment?.present.map((p) => p.source)).toEqual([[0], [1, 2], [3]]);
    state = appReducer(state, { type: "edit", side: "source", action: { type: "redo" } });
    expect(state.alignment?.present.map((p) => p.source)).toEqual([[0], [1, 2]]);
  });

  it("opens a project without an alignment at the clean-up step", () => {
    const file = toProjectFile(aligned());
    const restored = restoreProject({ ...file, alignment: [] });
    expect(restored.alignment).toBeNull();
    const state = appReducer(createInitialState("en"), {
      type: "loadProject",
      project: { ...file, alignment: [] },
    });
    expect(state.step).toBe("cleanup");
    expect(state.alignment).toBeNull();
  });

  it("clears the alignment when lines are merged", () => {
    let state = aligned();
    expect(state.alignment).not.toBeNull();
    const next = mergeSentences(state.source.history.present, 0);
    state = appReducer(state, { type: "edit", side: "source", action: { type: "commit", next } });
    expect(state.alignment).toBeNull();
    expect(state.align.status).toBe("idle");
  });

  it("keeps the alignment when lines are deleted or edited", () => {
    let state = aligned();
    const deleted = deleteSentences(state.source.history.present, [3]);
    state = appReducer(state, {
      type: "edit",
      side: "source",
      action: { type: "commit", next: deleted },
    });
    expect(state.alignment?.present.map((p) => p.source)).toEqual([[0], [1, 2]]);
    expect(state.align.status).toBe("done");

    const edited = editSentence(state.source.history.present, 0, "Uno.");
    state = appReducer(state, {
      type: "edit",
      side: "source",
      action: { type: "commit", next: edited },
    });
    expect(state.alignment?.present[0]).toMatchObject({ score: null, manual: true });
    expect(state.alignment?.present[1].manual).toBe(false);
  });

  it("round-trips approved pairs and defaults the flag for older files", () => {
    let state = aligned();
    const pairs = state.alignment?.present ?? [];
    state = appReducer(state, {
      type: "alignEdit",
      action: { type: "commit", next: setApproved(pairs, 1, true) },
    });
    const file = toProjectFile(state);
    expect(file.alignment.map((p) => p.approved)).toEqual([false, true, false]);
    const restored = restoreProject(structuredClone(file));
    expect(restored.alignment?.present.map((p) => p.approved)).toEqual([false, true, false]);
    const legacy = file.alignment.map(({ approved: _approved, ...rest }) => rest);
    const old = restoreProject({ ...file, alignment: legacy as typeof file.alignment });
    expect(old.alignment?.present.every((p) => p.approved === false)).toBe(true);
  });

  it("keeps the alignment when only chapters change", () => {
    let state = aligned();
    const next = markChapter(state.source.history.present, 1, "Next");
    state = appReducer(state, { type: "edit", side: "source", action: { type: "commit", next } });
    expect(state.alignment).not.toBeNull();
  });

  it("requires a title before the book details step can continue", () => {
    let state = aligned();
    expect(stepBlocker(state, "details")).toBeNull();
    state = appReducer(state, { type: "setDetails", edits: { title: "  " } });
    expect(stepBlocker(state, "details")).toBe("Give the book a title");
  });
});

describe("project errors", () => {
  it("explains a damaged project file but not a text encoding problem", () => {
    expect(friendlyError("msgspec.ValidationError: Object missing required field `metadata`")).toBe(
      BAD_PROJECT_MESSAGE,
    );
    expect(friendlyError("ValueError: alignment pair 3: source index 9 is outside 0..4")).toBe(
      BAD_PROJECT_MESSAGE,
    );
    expect(friendlyError("UnicodeDecodeError: 'utf-8' codec can't decode byte")).toMatch(/UTF-8/);
  });
});

describe("cover files", () => {
  it("accepts the four image types and rejects the rest", () => {
    expect(checkCoverFile({ name: "a.png", type: "image/png", size: 10 })).toBeNull();
    expect(checkCoverFile({ name: "a.webp", type: "", size: 10 })).toBeNull();
    expect(checkCoverFile({ name: "a.pdf", type: "application/pdf", size: 10 })).toMatch(/JPEG/);
    expect(checkCoverFile({ name: "a.png", type: "image/png", size: 6 * 1024 * 1024 })).toMatch(/5 MB/);
    expect(coverMediaType({ name: "x.JPG", type: "" })).toBe("image/jpeg");
  });
});
