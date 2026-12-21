# Roadmap

Ideas evaluated for feasibility but not scheduled. Each entry says what it would take and what could go wrong.

## Bring your own LLM (BYOK)

One optional connection, several uses. The user enters a base URL, API key and model in the browser. Requests go straight from the browser to that endpoint and never through a biBooks server. Nothing is enabled until a connection is set up.

- **Connection:** an OpenAI-compatible chat endpoint covers most providers and local servers (Ollama, LM Studio, llama.cpp). Settings need a "test connection" button, because browser access (CORS) depends on the provider: Anthropic allows it with an explicit opt-in header, and local servers need CORS enabled. The key stays in the browser, in session memory by default, with an opt-in "remember on this device".
- **Cost before running:** every job shows an estimate first (tokens, and a cost figure when the user enters the model's price), plus a progress bar and a way to cancel. Jobs work in small batches, so a failure loses one batch, not the book.
- **Uses, in order of value:**
  1. **Only one book (machine translation):** see below.
  2. **Alignment repair:** see the next section.
  3. **Commentary editions:** see further down.

### Only one book: generated translation

For readers who have the original but no published translation. This is what commercial services such as DuoText sell (upload one book, get it back with a machine translation, paid per page or by subscription).

- **Approach:** after Clean up, translate the reading side paragraph by paragraph, with a few paragraphs of context per request and a short glossary of names kept across the book, so names and terms stay consistent. Each translated paragraph becomes the other side of its pair, so no matching is needed: pairs are 1:1 by construction, and Review, Book details and every layout work unchanged. The project file stores the translation, so it is paid for once.
- **No-key options:** a local model through Ollama is free but slow on a laptop. Chrome's built-in on-device Translator API needs no key or download beyond the browser's own language packs, but it works only in Chrome and its quality is closer to classic machine translation. In-browser translation models (NLLB or Opus-MT through transformers.js) also work offline, but they are hundreds of MB and weaker on literary text.
- **Size:** a novel is roughly 100-150 k words, about 0.3-0.5 M tokens in and the same out. That costs little on small models and is noticeably more on top models. The estimate makes this visible before starting.
- **Honesty:** generated translations get a visible label in the app and in the EPUB ("Machine translation, not a published translation"), and the translation side stays editable in Review.
- **Risks:** uneven quality on literary style, idioms and dialogue. Provider terms and rate limits vary. Copyright is the user's responsibility, as with the two-book mode.
- **Effort:** medium. It reuses the BYOK connection, the pair model and all later steps. The new parts are the batch runner, the glossary and the cost estimate.

## LLM-assisted alignment repair

Uses the BYOK connection above.

- **Approach:** send only flagged windows (low score, unmatched runs, chapter boundaries) to the user's LLM endpoint with numbered sentences from both sides. Ask for a JSON list of groups (`source` and `target` index lists). Validate it in Python (ordered, contiguous, every sentence covered once) and show it as an accept/reject suggestion in the alignment editor. A "decision model" fits the same slot: choose between the vecalign and LLM groupings.
- **Why not full-book alignment:** vecalign already reaches 0-4% unmatched on real books. A whole novel is roughly 0.3-0.5 M input tokens, slower and more expensive than repairing about 5-10% of windows.
- **Risks:** a hand-checked gold alignment set is needed before any automatic decision model.
- **Effort:** medium, after the M2 alignment editor exists.

## Commentary editions

A second column with explanatory notes instead of a translation, for historical or older texts.

- **Approach:** one input text. A manual mode (write or paste notes per paragraph) works on its own. An LLM mode (the BYOK connection above) drafts notes for passages the user selects. Rendering reuses the existing pair layouts.
- **Risks:** factual errors in historical context. Generated notes need a visible "AI-generated" label and per-note editing. Cost scales with how much is annotated, so annotate selected passages, not every sentence.
- **Effort:** medium once the LLM connection exists; the manual mode is small.

## Adding and moving lines, notes

Clean up can delete, edit, merge, restore and mark chapters, but not add or reorder text.

- **Insert a line (useful, small):** type a missing sentence after the selected line, for example one the extraction lost or the translation left out. Keeps the matching like a restore: the new line joins its neighbours' pair or becomes its own unmatched pair.
- **Move lines (niche, medium):** for editions that order things differently (an epigraph before or after the chapter title, footnotes extracted inline, a paragraph the translator moved). Reordering one side breaks the matching's reading order, so after matching it would count as delete + insert and leave unmatched pairs to fix in Review. Most such cases are already handled by deleting the stray lines or fixing pairs in Review. Build it only if real books show the need.
- **Notes (useful, after tap-to-reveal):** attach them to pairs in Review, not to lines in Clean up, because lines get merged, split and re-matched. Render them as EPUB popup footnotes, the same mechanism as tap-to-reveal translations. Stored per pair in the project file, which is also the manual mode of commentary editions.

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
