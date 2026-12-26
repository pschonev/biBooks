import logging
import re
import unicodedata
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from functools import cache

import pysbd

from bibooks.domain import BookMetadata, Marks, Notes

logger = logging.getLogger(__name__)

SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")
BLOCK_SEPARATOR = re.compile(r"\n\s*\n")
INLINE_SPACE = re.compile(r"[^\S\n]")
HARD_WRAP_MAX_LINE = 100
START_MARKER = re.compile(
    r"\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG EBOOK", re.IGNORECASE
)
END_MARKER = re.compile(
    r"\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG EBOOK", re.IGNORECASE
)
CONTENTS_HEADINGS = frozenset(
    {
        "contents",
        "table of contents",
        "inhalt",
        "inhaltsverzeichnis",
        "table des matières",
        "table",
        "sommaire",
        "índice",
        "indice",
        "содержание",
        "оглавление",
    }
)
EN_DASH = chr(0x2013)
EM_DASH = chr(0x2014)
CONTENTS_TRAILING = f" .:;-{EN_DASH}{EM_DASH}"
CLOSERS_BY_OPENER: Mapping[str, str] = {
    "»": "«",
    "«": "»",
    "›": "‹",  # noqa: RUF001
    "‹": "›",  # noqa: RUF001
    "„": "“”",
    "“": "”",
    "‚": "‘’",  # noqa: RUF001
    '"': '"',
}
CLOSING_QUOTES = frozenset("".join(CLOSERS_BY_OPENER.values()))

type SentenceSplitter = Callable[[str], list[str]]


@dataclass(frozen=True, slots=True)
class Paragraph:
    text: str
    heading: bool = False
    marks: Marks = ()


@dataclass(frozen=True, slots=True)
class RawEntry:
    title: str
    paragraph_index: int


@dataclass(frozen=True, slots=True)
class RawBook:
    paragraphs: tuple[Paragraph, ...]
    toc: tuple[RawEntry, ...] = ()
    metadata: BookMetadata = field(default_factory=BookMetadata)
    notes: Notes = field(default_factory=dict)


def normalize_line(text: str) -> str:
    return text.strip().rstrip(CONTENTS_TRAILING).casefold()


def is_contents_heading(text: str) -> bool:
    return normalize_line(text) in CONTENTS_HEADINGS


def first_match(
    pattern: re.Pattern[str], texts: Sequence[str], begin: int
) -> int | None:
    return next((i for i in range(begin, len(texts)) if pattern.search(texts[i])), None)


def gutenberg_bounds(texts: Sequence[str]) -> tuple[int, int]:
    """Index range of the paragraphs strictly between the Gutenberg START and END marker lines."""
    start = first_match(START_MARKER, texts, 0)
    begin = 0 if start is None else start + 1
    end = first_match(END_MARKER, texts, begin)
    return begin, len(texts) if end is None else end


def has_gutenberg_marker(texts: Sequence[str]) -> bool:
    """Whether a Project Gutenberg START marker line is present (the same marker gutenberg_bounds trims at)."""
    return first_match(START_MARKER, texts, 0) is not None


def trim_gutenberg(blocks: Sequence[str]) -> list[str]:
    """Drop everything up to the START marker line and from the END marker line on."""
    begin, end = gutenberg_bounds(blocks)
    return list(blocks[begin:end])


def is_hard_wrapped(text: str) -> bool:
    """Blank-line-separated blocks of short lines (e.g. Project Gutenberg plain text)."""
    longest = max((len(line.strip()) for line in text.splitlines()), default=0)
    return (
        longest <= HARD_WRAP_MAX_LINE and len(BLOCK_SEPARATOR.split(text.strip())) > 1
    )


def paragraphs_from_text(text: str) -> list[str]:
    """Join the lines of each block when hard-wrapped, otherwise treat each line as a paragraph."""
    if is_hard_wrapped(text):
        blocks = BLOCK_SEPARATOR.split(text.strip())
    else:
        blocks = text.splitlines()
    return [" ".join(block.split()) for block in blocks if block.strip()]


def scan_quotes(expected: Sequence[str], text: str) -> list[str]:
    """Closing marks still expected after text, innermost last; expected is the state before it."""
    stack = list(expected)
    for char in text:
        closed = next(
            (i for i in reversed(range(len(stack))) if char in stack[i]), None
        )
        if closed is not None:
            del stack[closed:]
        elif char in CLOSERS_BY_OPENER:
            stack.append(CLOSERS_BY_OPENER[char])
    return stack


def leading_closers(expected: Sequence[str], piece: str) -> int:
    """How many characters at the start of piece belong to the previous sentence.

    That is a run of closing quotes for quotes still open, optionally after
    punctuation and spaces such as the tail of a spaced ellipsis (". . .«").
    """
    stack = list(expected)
    count = 0
    closed_at = 0
    while stack and count < len(piece):
        char = piece[count]
        if char in stack[-1]:
            stack.pop()
            count += 1
            closed_at = count
        elif char in CLOSING_QUOTES or not is_punctuation_only(char):
            break
        else:
            count += 1
    return closed_at


def is_punctuation_only(text: str) -> bool:
    return all(c.isspace() or unicodedata.category(c).startswith("P") for c in text)


def continues_sentence(text: str) -> bool:
    """Whether text, after any leading dash, starts lowercase, e.g. a speech tag after a quote."""
    return text.lstrip(f"-{EN_DASH}{EM_DASH} ")[:1].islower()


def join_piece(first: str, second: str) -> str:
    return first + second if second[0] in CLOSING_QUOTES else f"{first} {second}"


def prepend_piece(leading: str, second: str) -> str:
    only_quotes = all(c in CLOSERS_BY_OPENER for c in leading)
    return leading + second if only_quotes else f"{leading} {second}"


def mend_sentences(pieces: Sequence[str]) -> list[str]:
    """Reattach closing quotes and punctuation-only pieces that the splitter cut off."""
    mended: list[str] = []
    expected: list[str] = []
    for piece in pieces:
        if not mended:
            mended.append(piece)
            expected = scan_quotes(expected, piece)
            continue
        count = leading_closers(expected, piece)
        mended[-1] += piece[:count]
        rest = piece[count:].lstrip()
        expected = scan_quotes(expected, piece)
        if not rest:
            continue
        if is_punctuation_only(rest) or (count > 0 and continues_sentence(rest)):
            mended[-1] = join_piece(mended[-1], rest)
        else:
            mended.append(rest)
    if len(mended) > 1 and is_punctuation_only(mended[0]):
        mended[:2] = [prepend_piece(mended[0], mended[1])]
    return mended


def split_paragraph(paragraph: str, language: str) -> list[str]:
    split = sentence_splitter(language)
    # pysbd silently drops text from paragraphs containing non-breaking spaces.
    sentences = (s.strip() for s in split(INLINE_SPACE.sub(" ", paragraph)))
    return mend_sentences([s for s in sentences if s])


def sentences_from_paragraphs(paragraphs: Sequence[str], language: str) -> list[str]:
    return [s for p in paragraphs for s in split_paragraph(p, language)]


@cache
def sentence_splitter(language: str) -> SentenceSplitter:
    try:
        return pysbd.Segmenter(language=language, clean=False).segment
    except ValueError:
        logger.warning(
            "pysbd does not support language %r; using a simple regex splitter",
            language,
        )
        return SENTENCE_END.split
