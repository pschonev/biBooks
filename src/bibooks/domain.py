from dataclasses import dataclass
from typing import Literal

Layout = Literal["vertical", "side-by-side"]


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
