import logging
import re
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from functools import cache

import pysbd

from bibooks.domain import BookMetadata

logger = logging.getLogger(__name__)

SENTENCE_END = re.compile(r"(?<=[.!?…])\s+")
BLOCK_SEPARATOR = re.compile(r"\n\s*\n")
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

type SentenceSplitter = Callable[[str], list[str]]


@dataclass(frozen=True, slots=True)
class Paragraph:
    text: str
    heading: bool = False


@dataclass(frozen=True, slots=True)
class RawEntry:
    title: str
    paragraph_index: int


@dataclass(frozen=True, slots=True)
class RawBook:
    paragraphs: tuple[Paragraph, ...]
    toc: tuple[RawEntry, ...] = ()
    metadata: BookMetadata = field(default_factory=BookMetadata)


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


def split_paragraph(paragraph: str, language: str) -> list[str]:
    split = sentence_splitter(language)
    sentences = (s.strip() for s in split(paragraph))
    return [s for s in sentences if s]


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
