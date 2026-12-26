import re
from bisect import bisect_left
from collections.abc import Sequence
from dataclasses import dataclass, replace

from bibooks.domain import ChapterStart, ExtractedText, Mark, RichText
from bibooks.extract.text import (
    Paragraph,
    RawBook,
    RawEntry,
    gutenberg_bounds,
    has_gutenberg_marker,
    is_contents_heading,
    normalize_line,
    split_paragraph,
)
from bibooks.marks import split_marks

BODY_MIN_SENTENCES = 2
BODY_MIN_CHARS = 120
MIN_CHAPTERS_FROM_TOC = 2
CONTENTS_SCAN_DIVISOR = 10
CONTENTS_MIN_SCAN = 30
CONTENTS_MAX_LINES = 100
CONTENTS_TITLE_MAX_CHARS = 150
TOC_CONTENTS_MAX_PARAGRAPHS = 300
MIN_SHAPED_SHARE = 0.5
CHAPTER_KEYWORDS = ("chapter", "kapitel", "chapitre", "capítulo", "capitolo", "глава")
KEYWORD_PATTERN = "|".join(CHAPTER_KEYWORDS)
ROMAN = r"(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})"
KEYWORD_PREFIX = re.compile(rf"(?i:(?:{KEYWORD_PATTERN})\s+)")
KEYWORD_ANYWHERE = re.compile(rf"(?i:\b(?:{KEYWORD_PATTERN})\b)")
CHAPTER_TOKEN = re.compile(
    rf"(?:(?i:(?:{KEYWORD_PATTERN})\s+(?:\d+|{ROMAN}))|{ROMAN}|\d+)(?!\w)"
)


@dataclass(frozen=True, slots=True)
class Flow:
    """Paragraphs that survived trimming and the sentence index each one starts at."""

    begin: int
    end: int
    kept: tuple[int, ...]
    sentence_starts: tuple[int, ...]
    body_start: int | None
    last_before_body: int | None


def contents_key(text: str) -> str:
    """Leading chapter number (roman or arabic) of a contents line, else the normalized line."""
    token = CHAPTER_TOKEN.match(text.strip())
    if token is None:
        return normalize_line(text)
    return KEYWORD_PREFIX.sub("", token.group()).upper()


def is_chapter_shaped(title: str) -> bool:
    """Starts with a chapter number or contains a chapter keyword, like entries after the front matter."""
    return (
        CHAPTER_TOKEN.match(title.strip()) is not None
        or KEYWORD_ANYWHERE.search(title) is not None
    )


def contents_end(
    texts: Sequence[str], indices: Sequence[int], begin: int
) -> int | None:
    """Position of the first line after `begin` whose key repeats an earlier one: the real first chapter heading."""
    seen: set[str] = set()
    for pos in range(begin, min(begin + CONTENTS_MAX_LINES, len(indices))):
        text = texts[indices[pos]]
        if len(text) > CONTENTS_TITLE_MAX_CHARS:
            return None
        key = contents_key(text)
        if key in seen:
            return pos
        seen.add(key)
    return None


def drop_contents_block(texts: Sequence[str], indices: list[int]) -> list[int]:
    """Remove a plain-text contents list near the start, if one is clearly delimited."""
    scan = max(len(indices) // CONTENTS_SCAN_DIVISOR, CONTENTS_MIN_SCAN)
    for pos in range(min(scan, len(indices))):
        if not is_contents_heading(texts[indices[pos]]):
            continue
        end = contents_end(texts, indices, pos + 1)
        if end is not None:
            return indices[:pos] + indices[end:]
    return indices


def toc_contents_paragraphs(toc: Sequence[RawEntry]) -> set[int]:
    """Paragraphs from each TOC entry titled like a contents heading up to the next TOC target."""
    ordered = sorted(toc, key=lambda entry: entry.paragraph_index)
    dropped: set[int] = set()
    for pos, entry in enumerate(ordered):
        if not is_contents_heading(entry.title):
            continue
        stop = next(
            (
                e.paragraph_index
                for e in ordered[pos + 1 :]
                if e.paragraph_index > entry.paragraph_index
            ),
            None,
        )
        if (
            stop is not None
            and stop - entry.paragraph_index <= TOC_CONTENTS_MAX_PARAGRAPHS
        ):
            dropped.update(range(entry.paragraph_index, stop))
    return dropped


def kept_paragraphs(
    raw: RawBook, texts: Sequence[str], *, auto_clean: bool
) -> tuple[int, int, list[int]]:
    """Paragraph range and kept paragraph indices; without auto_clean nothing is trimmed or dropped."""
    if not auto_clean:
        return 0, len(texts), list(range(len(texts)))
    begin, end = gutenberg_bounds(texts)
    listed = toc_contents_paragraphs(raw.toc)
    kept = drop_contents_block(texts, [i for i in range(begin, end) if i not in listed])
    return begin, end, kept


def rich_sentences(paragraph: Paragraph, sentences: Sequence[str]) -> list[RichText]:
    """Sentences of a paragraph with their share of its marks; the first one starts it."""
    marks = paragraph.marks
    if not any(m.kind == "h" for m in marks):
        marks = (Mark("p", 0, 0), *marks)
    found = split_marks(paragraph.text, marks, sentences)
    return [RichText(s, m) for s, m in zip(sentences, found, strict=True)]


def build_flow(
    raw: RawBook, language: str, *, auto_clean: bool = True
) -> tuple[list[RichText], Flow]:
    texts = [p.text for p in raw.paragraphs]
    begin, end, kept = kept_paragraphs(raw, texts, auto_clean=auto_clean)
    sentences: list[RichText] = []
    starts: list[int] = []
    body_pos: int | None = None
    for pos, i in enumerate(kept):
        starts.append(len(sentences))
        found = split_paragraph(texts[i], language)
        is_body = len(found) >= BODY_MIN_SENTENCES or len(texts[i]) >= BODY_MIN_CHARS
        if body_pos is None and is_body:
            body_pos = pos
        sentences.extend(rich_sentences(raw.paragraphs[i], found))
    body_start = None if body_pos is None else starts[body_pos]
    last_before_body = None if not body_pos else starts[body_pos - 1]
    starts.append(len(sentences))
    flow = Flow(begin, end, tuple(kept), tuple(starts), body_start, last_before_body)
    return sentences, flow


def sentence_index(flow: Flow, paragraph_index: int) -> int | None:
    """Sentence index of the first kept paragraph at or after the given one, if inside the book."""
    if not flow.begin <= paragraph_index < flow.end:
        return None
    index = flow.sentence_starts[bisect_left(flow.kept, paragraph_index)]
    return index if index < flow.sentence_starts[-1] else None


def drop_front_matter(
    items: list[tuple[int, str]], flow: Flow
) -> list[tuple[int, str]]:
    """Drop entries before the first body paragraph, except the last if it is adjacent to the body or chapter-shaped."""
    if flow.body_start is None:
        return items
    front = [item for item in items if item[0] < flow.body_start]
    body = items[len(front) :]
    if front and keeps_last_front_entry(front[-1], body, flow):
        return [front[-1], *body]
    return body


def keeps_last_front_entry(
    entry: tuple[int, str], body: Sequence[tuple[int, str]], flow: Flow
) -> bool:
    if entry[0] == flow.last_before_body:
        return True
    if not body or not is_chapter_shaped(entry[1]):
        return False
    shaped = sum(1 for _, title in body if is_chapter_shaped(title))
    return shaped >= len(body) * MIN_SHAPED_SHARE


def heading_length(
    paragraphs: Sequence[Paragraph], flow: Flow, index: int, limit: int
) -> int:
    """Sentences of the heading paragraphs starting at sentence `index`, none if they would be the whole chapter up to `limit`."""
    pos = end = bisect_left(flow.sentence_starts, index)
    while (
        end < len(flow.kept)
        and paragraphs[flow.kept[end]].heading
        and flow.sentence_starts[end + 1] <= limit
    ):
        end += 1
    length = flow.sentence_starts[end] - flow.sentence_starts[pos]
    return 0 if index + length == limit else length


def chapter_starts(
    entries: Sequence[RawEntry],
    paragraphs: Sequence[Paragraph],
    sentences: Sequence[RichText],
    flow: Flow,
) -> tuple[list[RichText], tuple[ChapterStart, ...]]:
    """Sentences without the heading lines that open chapters, and one chapter start per sentence index.

    Each start points at the first sentence after its heading lines, which it keeps in `lines`.
    The first surviving chapter also owns the front matter, so it starts at sentence 0.
    """
    title_at: dict[int, str] = {}
    for entry in entries:
        index = sentence_index(flow, entry.paragraph_index)
        if index is None or is_contents_heading(entry.title):
            continue
        title_at[index] = entry.title
    items = drop_front_matter(sorted(title_at.items()), flow)
    if not items:
        return list(sentences), ()
    limits = [index for index, _ in items[1:]] + [len(sentences)]
    kept: list[RichText] = []
    starts: list[ChapterStart] = []
    cursor = 0
    for (index, title), limit in zip(items, limits, strict=True):
        count = heading_length(paragraphs, flow, index, limit)
        kept.extend(sentences[cursor:index])
        heading = sentences[index : index + count]
        lines = tuple(s.text for s in heading)
        line_marks = tuple(
            tuple(m for m in s.marks if m.kind not in ("h", "p")) for s in heading
        )
        starts.append(
            ChapterStart(len(kept), title, lines, line_marks if any(line_marks) else ())
        )
        cursor = index + count
    kept.extend(sentences[cursor:])
    if starts and flow.body_start is not None:
        starts[0] = replace(starts[0], sentence_index=0)
    return kept, tuple(starts)


def heading_entries(
    paragraphs: Sequence[Paragraph], kept: Sequence[int]
) -> list[RawEntry]:
    """One entry per run of consecutive heading paragraphs, titled with the joined heading texts."""
    groups: list[tuple[int, list[str]]] = []
    in_run = False
    for i in kept:
        paragraph = paragraphs[i]
        if not paragraph.heading:
            in_run = False
        elif in_run:
            groups[-1][1].append(paragraph.text)
        else:
            groups.append((i, [paragraph.text]))
            in_run = True
    return [RawEntry(" ".join(texts), i) for i, texts in groups]


def build_extracted(
    raw: RawBook, language: str, *, auto_clean: bool = True
) -> ExtractedText:
    """Trimmed sentences of a book with chapter starts from its TOC, or from headings as a fallback.

    Heading paragraphs that open a chapter leave the sentences and become the start's title lines.
    """
    sentences, flow = build_flow(raw, language, auto_clean=auto_clean)
    paragraphs = raw.paragraphs
    kept, starts = chapter_starts(raw.toc, paragraphs, sentences, flow)
    if len(starts) < MIN_CHAPTERS_FROM_TOC:
        entries = heading_entries(paragraphs, flow.kept)
        kept, starts = chapter_starts(entries, paragraphs, sentences, flow)
    if len(starts) < MIN_CHAPTERS_FROM_TOC:
        kept, starts = sentences, ()
    gutenberg = has_gutenberg_marker([p.text for p in paragraphs])
    return ExtractedText(
        sentences=tuple(s.text for s in kept),
        chapter_starts=starts,
        metadata=raw.metadata,
        gutenberg=gutenberg,
        marks=tuple(s.marks for s in kept),
        notes=raw.notes,
    )
