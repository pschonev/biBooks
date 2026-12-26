<h1>
  <a href="https://pschonev.github.io/biBooks/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/logo/logo-dark.svg">
      <img src="docs/logo/logo-light.svg" alt="biBooks" height="64">
    </picture>
  </a>
</h1>

Turn two editions of the same book, the original and a published translation, into one bilingual e-book for language learning. biBooks matches them sentence by sentence and writes an EPUB for Kindle, Kobo, Tolino or any other e-reader.

**[Open the web app](https://pschonev.github.io/biBooks/)**: free, open source, nothing to install. Everything runs in your browser, so your books are never uploaded.



https://github.com/user-attachments/assets/412d0942-ff2b-4ef0-a65e-50bdda42f1f4



<p align="center"><sub>biBooks in 40 seconds: add two editions of a book, match them sentence by sentence, check the pairs, read.</sub></p>


<!-- Kindle photos: add docs/images/kindle-1.jpg and docs/images/kindle-2.jpg, then uncomment.
<p>
  <img src="docs/images/kindle-1.jpg" alt="A bilingual book on a Kindle" width="49%">
  <img src="docs/images/kindle-2.jpg" alt="Close-up of a bilingual page on a Kindle" width="49%">
</p>
-->

## What it does

- **Real translations, not machine translation.** You bring both editions, for example Lermontov in Russian and a published German translation, and biBooks pairs each passage with its translation. 1:1, 1:n and n:1 matches and omissions are handled.
- **Whole e-books in, one e-book out.** EPUB, plain text or pasted text. License text, tables of contents and front matter are removed; chapters, title, author and cover are taken from the EPUB.
- **You stay in control.** Clean up both texts, review every match with the weak spots highlighted, fix pairs by hand, and set chapters on both sides so headings show both titles.
- **Made for e-readers.** Read the translation underneath each passage, side by side, or on tap. No fonts or scripts in the book, so it works on e-ink. Optional Russian stress marks.
- **Private and free.** The web app runs entirely in your browser (Pyodide, WebAssembly). There is also a command-line tool. MIT licensed.

You need both editions of the book. biBooks is meant for books you own or that are in the public domain. A translation has its own copyright, separate from the original, so check both.

### Reading the result

- **Kindle:** send the EPUB with [Send to Kindle](https://www.amazon.com/sendtokindle). A Kindle cannot open an EPUB copied over USB.
- **Kobo, Tolino, PocketBook, Apple Books, KOReader:** open or copy the EPUB directly.
- **Tap to look up words:** build a free dictionary for your language pair with [wiktionary-to-kindle](https://github.com/nyg/wiktionary-to-kindle).

## Command-line tool

The rest of this README covers the CLI, which is faster for long books (a novel aligns in about 3 minutes) and scriptable.

### Install

```bash
uv tool install git+https://github.com/pschonev/biBooks
```

With Russian stress marks:

```bash
uv tool install "bibooks[russian] @ git+https://github.com/pschonev/biBooks"
```

Notes:

- Vecalign builds a Cython extension, so a C compiler is required.
- The `russian` extra downloads about 27 MB of ruaccent models on first use.
- The `torch` extra adds the `sentence-transformers` embedding backend.

### Usage

Inputs are `.txt` or `.epub` files. Text is split into sentences automatically. Files that already have one sentence per line (see `books/`) are kept as they are.

```bash
bibooks create SOURCE TARGET -o book.epub --src-lang en --tgt-lang de \
    --title "The Sign of the Four" --chapter-regex "CHAPTER .{1,4} .*"
```

Run `bibooks create --help` for all options.

#### Whole e-books

Two EPUBs of the same book usually work as they are:

```bash
bibooks create a.epub b.epub -o out.epub --src-lang en --tgt-lang de
```

Extraction handles the structure of the books:

- Project Gutenberg header and license are cut at the `*** START/END OF THE PROJECT GUTENBERG EBOOK ***` markers (`.txt` and `.epub`).
- Cover, navigation, contents, copyright and non-linear spine documents are skipped. A plain contents list at the start of the text is removed when its titles repeat as chapter headings.
- Chapters come from the source EPUB's table of contents (EPUB3 nav, else NCX), or from `h1`-`h3` headings when there is no usable table of contents. `--chapter-regex` takes precedence. Plain `.txt` input has no automatic chapters.
- Title, author, publisher, description and cover are taken from the source EPUB. `--title`, `--author`, `--publisher`, `--description` and `--cover IMAGE` override them. The title falls back to the file name. The year is never taken from the source (a Project Gutenberg date is the ebook release date); set it with `--year`.

Front matter such as title pages and translator credits can still add a few messy pairs at the start. Clean each side with:

```bash
bibooks create a.epub b.epub -o out.epub \
    --src-skip-start 12 --src-skip-end 3 --src-drop-regex "^Page \d+$" \
    --tgt-skip-start 8 --tgt-drop-regex "^Seite \d+$"
```

`bibooks extract` writes the cleaned sentences of one book, one per line, so you can check what the aligner will see (it logs how many chapters it found):

```bash
bibooks extract a.epub -o a.txt --lang en --skip-start 12 --drop-regex "^Page \d+$"
```

#### Quality summary

After aligning, `create` logs one line with the number of pairs, the share of unmatched pairs (a sentence with no counterpart), the median and 90th percentile score and the longest run of unmatched pairs. It warns when 15% or more of the pairs are unmatched or 25 or more unmatched pairs follow each other. Healthy books are at 0-3% unmatched with runs of at most about 13.

#### Project files

A `.bibooks.json` project is a versioned, self-contained snapshot: metadata (with cover), both texts with their cleaned sentences, chapter starts, the alignment and the settings. The web app saves and opens them. Build an EPUB from one without aligning again:

```bash
bibooks build-project book.bibooks.json -o out.epub [--stress] [--join-short-pairs] [--save-alignment-json]
```

Loading validates the alignment: every sentence of both sides is in exactly one pair, the indices of a pair are consecutive, and pairs follow the text order. `--stress` (or `"stress": true` in the file's settings) needs a Russian source. `--join-short-pairs` (or `"join_short_pairs": true` in the settings) joins very short pairs with the pair before them.

#### TOML config

Describe the book in a TOML file and build it:

```bash
bibooks build configs/verne.toml
```

```toml
[book]
title = "Le tour du monde en quatre-vingts jours"
author = "Jules Verne"
chapter_regex = "[IVX]+$"

[source]
path = "../books/verne/verne_fr.txt"
language = "fr"

[target]
path = "../books/verne/verne_en.txt"
language = "en"

[output]
path = "../output/verne.epub"
layout = "alternating"
```

Relative paths are resolved against the config file's directory.

#### Config reference

| Section | Key | Default | Meaning |
| --- | --- | --- | --- |
| `book` | `title` | source EPUB title, else source file name | Book title |
| `book` | `author` | source EPUB author, else `"Unknown"` | Author |
| `book` | `year` | none | Publication year (not read from the source EPUB) |
| `book` | `publisher`, `description` | source EPUB metadata | Book metadata |
| `book` | `cover` | source EPUB cover | Cover image file, relative to the config |
| `book` | `chapter_regex` | none | A source sentence matching this regex starts a chapter (overrides automatic chapters) |
| `source`, `target` | `path` | required | Input `.txt` or `.epub` |
| `source`, `target` | `language` | required | Language code (for example `en`, `de`, `ru`) |
| `source`, `target` | `skip_start`, `skip_end` | `0` | Sentences to drop at the start and end |
| `source`, `target` | `drop_regex` | none | Drop every sentence matching this regex |
| `source` | `stress` | `false` | Add Russian stress marks with ruaccent (needs the `russian` extra) |
| `output` | `path` | required | EPUB file to write |
| `output` | `layout` | `"alternating"` | `"alternating"`, `"side-by-side"` or `"footnotes"` (the old name `vertical` is still accepted) |
| `output` | `translation.marker` | `"numbered"` | For the footnotes layout: `"numbered"`, `"asterisk"`, `"diamond"`, `"invisible"` or `"custom"`. CLI: `--translation-marker` |
| `output` | `translation.custom` | `""` | Up to four printable characters for a custom marker. Blank uses numbered markers. CLI: `--custom-marker` |
| `output` | `join_short_pairs` | `false` | Join very short pairs (both sides up to 60 characters) with the pair before them in the book; the alignment is unchanged. CLI: `--join-short-pairs` |
| `output` | `save_alignment_json` | `false` | Also write `<output>.align.json` |
| `alignment` | `embedding_backend` | `"onnx"` | `"onnx"` or `"sentence-transformers"` |
| `alignment` | `model_name` | `Xenova/paraphrase-multilingual-MiniLM-L12-v2` | Hugging Face model repository |
| `alignment` | `onnx_file` | `onnx/model_quantized.onnx` | ONNX file in the repository |
| `alignment` | `aligner` | `"vecalign"` | `"vecalign"` (`"sentalign"` is reserved, not implemented) |
| `alignment` | `batch_size` | `32` | Embedding batch size |
| `alignment` | `device` | `"cpu"` | Device for `sentence-transformers` |
| `alignment` | `max_alignment_size` | `8` | Largest n+m of an n:m alignment |
| `alignment` | `search_buffer` | `10` | Vecalign search window around the coarse path |

## Embedding backends

The default is an int8 ONNX export of `paraphrase-multilingual-MiniLM-L12-v2`, run with `onnxruntime`. It downloads once from the Hugging Face hub and needs no PyTorch. It was chosen after comparing against the alignments of the original LASER setup on The Sign of the Four (en-de): MiniLM int8 F1 0.797, mpnet int8 0.785, potion 0.661.

The `sentence-transformers` backend (`bibooks[torch]`) accepts any model from that library.

## Layouts

- `alternating`: each source passage is followed by its translation, smaller and in gray italics.
- `side-by-side`: the same, but on wide screens the two passages sit in two columns. Narrow screens and e-ink readers without media query support fall back to the alternating look.
- `footnotes`: choose **Translation on tap** in Book details or use `--layout footnotes` with `bibooks create`. Tap the marker after a passage or chapter title to see its translation. Readers that don't show pop-ups jump to the translation at the end of the chapter. Tap the link there to return.

### Translation markers

Numbered markers (`T1`, `T2`, …) are the default. The book's own footnotes keep separate numbers. You can use an asterisk, a diamond or a custom symbol instead, for example `--layout footnotes --translation-marker custom --custom-marker "§"`.

**Invisible** (`--translation-marker invisible`) makes the whole passage a link. This is experimental: some readers may style links differently or interpret a tap as a page turn, and selecting words for highlighting or dictionary lookup may be harder. Untranslated passages stay plain. A translation without an original still gets a numbered link.

### Formatting and footnotes

Italics, bold, underline, strikethrough, small caps, superscript and subscript are kept from EPUB input, as are paragraph starts and linked footnotes. Footnotes are numbered per chapter and listed at its end, with links in both directions. Many reading apps show them as a pop-up when tapped; others jump to the note. Plain text input has no formatting to keep, a bare `[1]` without a link stays in the text, and images are dropped. In the web app you can change formatting and add, edit or remove footnotes while cleaning up lines.

## Alignment JSON

With `save_alignment_json`, a `<output>.align.json` file is written next to the EPUB. It contains one record per aligned pair: `source_indices`, `target_indices`, `source_text`, `target_text`, `score` and `source_display`. Empty index lists mark omitted passages.

## Development

```bash
uv sync --all-groups --all-extras
uv run poe check
uv run pytest -m slow
```

`pytest` skips the slow tests by default. They download a model or run real inference.

## Web app internals

The web app at <https://pschonev.github.io/biBooks/> runs the same Python package in the browser with Pyodide, and computes the sentence embeddings with transformers.js (ONNX). Your texts never leave your machine.

- The first visit downloads about 150 MB (Python runtime plus the embedding model). The browser caches it for later visits.
- Embedding runs multithreaded in WebAssembly. A full novel takes about 5-15 minutes depending on the computer; the app measures your device and shows an estimate before matching. The CLI is faster for long books.
- Russian stress marks also work in the web app (about 27 MB download the first time).

Run it locally:

```bash
uv run python scripts/prepare_web_assets.py
cd web && npm install && npm run dev
```

`prepare_web_assets.py` builds the `bibooks` wheel and a Pyodide build of Vecalign (needs `git`, and downloads Python 3.14 and Emscripten on the first run; pass `--vecalign-wheel PATH` to skip that build).

## Roadmap

Evaluated ideas (LLM-assisted alignment repair, commentary editions, tap-to-reveal translations, dictionaries, a desktop app) are described in [docs/roadmap.md](docs/roadmap.md).

## Credits

- Alignment: [Vecalign](https://github.com/thompsonb/vecalign) by Brian Thompson, Apache-2.0.
- Russian stress marks: [ruaccent](https://github.com/Den4ikAI/ruaccent) by Denis Petrov, MIT.
- Web app font: [Literata](https://github.com/googlefonts/literata), SIL Open Font License.
- Full license texts are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
- The idea and the first procedure come from a [MobileRead forum post from 2016](https://www.mobileread.com/forums/showthread.php?t=39719#8) by slex and doviende, and a [blog post on creating parallel texts](https://languagefixation.wordpress.com/2011/02/23/how-to-create-parallel-texts-for-language-learning-part-2/).

## License

MIT
