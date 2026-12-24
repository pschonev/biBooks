from dataclasses import dataclass
from typing import Literal

Layout = Literal["alternating", "side-by-side"]
LEGACY_ALTERNATING = "vertical"


def upgrade_layout(raw: object, *parents: str) -> object:
    """Rename the legacy layout "vertical" in a freshly decoded document.

    `parents` is the key path to the table that holds `layout`.
    """
    table = raw
    for key in parents:
        table = table.get(key) if isinstance(table, dict) else None
    if isinstance(table, dict) and table.get("layout") == LEGACY_ALTERNATING:
        table["layout"] = "alternating"
    return raw


@dataclass(frozen=True, slots=True)
class AlignedPair:
    source_indices: tuple[int, ...]
    target_indices: tuple[int, ...]
    source_text: str
    target_text: str
    score: float
    source_display: str | None = None


@dataclass(frozen=True, slots=True)
class Chapter:
    title: str
    pairs: tuple[AlignedPair, ...]
    translated_title: str | None = None


@dataclass(frozen=True, slots=True)
class ChapterStart:
    sentence_index: int
    title: str
    lines: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Cover:
    media_type: str
    data: bytes


@dataclass(frozen=True, slots=True)
class BookMetadata:
    title: str | None = None
    author: str | None = None
    language: str | None = None
    date: str | None = None
    publisher: str | None = None
    description: str | None = None
    cover: Cover | None = None
    source: str | None = None


@dataclass(frozen=True, slots=True)
class ExtractedText:
    sentences: tuple[str, ...]
    chapter_starts: tuple[ChapterStart, ...]
    metadata: BookMetadata
    gutenberg: bool = False


@dataclass(frozen=True, slots=True)
class BookMeta:
    title: str
    author: str
    source_language: str
    target_language: str
    year: str | None = None
    publisher: str | None = None
    description: str | None = None
    cover: Cover | None = None


def display_text(pair: AlignedPair) -> str:
    """Source text to show in the book (e.g. with stress marks), falling back to the plain text."""
    return pair.source_display or pair.source_text
