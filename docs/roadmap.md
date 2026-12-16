# Roadmap

Ideas evaluated for feasibility but not scheduled. Each entry says what it would take and what could go wrong.

## LLM-assisted alignment repair

Optional, bring your own API key (base URL + key, entered in the browser, never sent to a biBooks server).

- **Approach:** send only flagged windows (low score, unmatched runs, chapter boundaries) to the user's LLM endpoint with numbered sentences from both sides. Ask for a JSON list of groups (`source` and `target` index lists). Validate it in Python (ordered, contiguous, every sentence covered once) and show it as an accept/reject suggestion in the alignment editor. A "decision model" fits the same slot: choose between the vecalign and LLM groupings.
- **Why not full-book alignment:** vecalign already reaches 0-4% unmatched on real books. A whole novel is roughly 0.3-0.5 M input tokens, slower and more expensive than repairing about 5-10% of windows.
- **Risks:** browser access (CORS) depends on the provider (Anthropic allows direct browser access with an explicit opt-in; local servers need CORS enabled), so the settings need a "test connection" button. A hand-checked gold alignment set is needed before any automatic decision model.
- **Effort:** medium, after the M2 alignment editor exists.

## Commentary editions

A second column with explanatory notes instead of a translation, for historical or older texts.

- **Approach:** one input text. A manual mode (write or paste notes per paragraph) works on its own. An LLM mode (same bring-your-own-key connection as above) drafts notes for passages the user selects. Rendering reuses the existing pair layouts.
- **Risks:** factual errors in historical context. Generated notes need a visible "AI-generated" label and per-note editing. Cost scales with how much is annotated, so annotate selected passages, not every sentence.
- **Effort:** medium once the LLM connection exists; the manual mode is small.

## Collapsible or tap-to-reveal translations

Read in the target language and reveal the other text only when needed.

- **Approach:** EPUB 3 popup footnotes (`epub:type="noteref"` / `"footnote"`) are the most portable: Kindle, Kobo and Apple Books show them as tap-to-open popups. `<details>`/`<summary>` is a second option, but many e-ink readers ignore it or always expand it, and EPUBs must not use JavaScript.
- **Risks:** behaviour differs per device and app; needs testing on real e-readers.
- **Effort:** small (templates and CSS) plus device testing.

## Dictionaries

Tap-to-define in the language being learned.

- **Approach:** do not build dictionaries ourselves. [wiktionary-to-kindle](https://github.com/nyg/wiktionary-to-kindle) (BSD-3-Clause, maintained) already builds Kindle dictionaries from Wiktionary for any language pair. Link to it from the README and the web app's download step.
- **Our part:** keep `dc:language` and per-side `lang`/`xml:lang` attributes correct so readers pick the right dictionary. Test on a device whether Kindle honours per-paragraph `lang` in mixed-language books.
- **Next step (idea):** pair-specific instructions in the Download step, since both languages are known there. For example: "In wiktionary-to-kindle choose edition **German**, word language **Russian**", or the English edition when kaikki.org has no edition in the reader's language.
- **Prebuilt dictionaries (idea):** ask the wiktionary-to-kindle author whether they would publish ready-made dictionaries for popular pairs in their own releases. Real combinations are only "reader's edition (about a dozen exist, English covers nearly every language) × our word languages", not every pair.
- **Ruled out:** building in the browser (the tool is Java with a native build step, input is about 1 GB per language, and kaikki.org sends no CORS headers) and building a fixed set in GitHub Actions (50–300 MB per file, weekly data changes, CC BY-SA attribution, and a browser can't trigger an Action without a token).
- **Open:** other readers (Kobo, KOReader/StarDict) would need a different tool.

## Reading aids in the browser (pinyin)

Display-only additions to the book's own text, applied after matching like the CLI's `--stress`. In the web app they sit in the Book details step next to the layout choice.

- **Russian stress marks (done):** [ruaccent](https://github.com/Den4ikAI/ruaccent) (MIT) in tiny mode, in the CLI (`russian` extra) and in the browser (a TypeScript port in `web/src/stress`, about 27 MB of models downloaded on first use). `web/src/stress/ruaccentParity.test.ts` compares the port with the Python output when `RUACCENT_MODELS` points at the downloaded models.
- **Chinese pinyin (idea):** [pypinyin](https://github.com/mozillazg/python-pinyin) is pure Python, MIT, about 0.8 MB, and installs in Pyodide with micropip. Showing it as ruby text (`<ruby>`) is EPUB 3 standard, but rendering differs between e-readers, so it needs device testing. This is the cheapest reading aid to add, in both the CLI and the browser.
- **Effort:** small.

## Desktop app

- **Status:** low priority. With multithreaded WebAssembly the browser aligns a novel in about 5-7 minutes against about 3 minutes in the CLI, so the web app stays the main path, with a hint to use the CLI for long books.
- **Approach if needed:** Tauri with a bundled Python sidecar, or a packaged local server that opens the same web UI.
- **Risks:** packaging and code signing for three platforms, and updates.
