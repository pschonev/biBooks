from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Literal, NamedTuple

Layout = Literal["alternating", "side-by-side", "footnotes"]
TranslationMarker = Literal["numbered", "asterisk", "diamond", "invisible", "custom"]


@dataclass(frozen=True, slots=True)
class TranslationOptions:
    marker: TranslationMarker = "numbered"
    custom: str = ""

    def __post_init__(self) -> None:
        if len(self.custom) > 4 or not self.custom.isprintable():
            msg = "A custom translation marker must contain at most 4 printable characters."
            raise ValueError(msg)

    def label(self, numbered: str) -> str:
        if self.marker == "asterisk":
            return "*"
        if self.marker == "diamond":
            return "◇"
        if self.marker == "custom":
            return self.custom.strip() or numbered
        return numbered


LEGACY_ALTERNATING = "vertical"
MarkKind = Literal["i", "b", "u", "s", "sc", "sup", "sub", "br", "note", "p", "h"]


class Mark(NamedTuple):
    """Formatting of text[start:end], in code points.

    "br" (line break), "note" (note reference) and "p" (first sentence of a paragraph)
    mark a position, so start equals end. "h" covers a heading inside a chapter.
    """

    kind: MarkKind
    start: int
    end: int
    note: str | None = None


Marks = tuple[Mark, ...]


@dataclass(frozen=True, slots=True)
class RichText:
    text: str
    marks: Marks = ()


Notes = Mapping[str, tuple[RichText, ...]]


def note_ids(marks: Marks) -> tuple[str, ...]:
    return tuple(m.note for m in marks if m.note is not None)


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
    source_marks: Marks = ()
    target_marks: Marks = ()


@dataclass(frozen=True, slots=True)
class Chapter:
    title: str
    pairs: tuple[AlignedPair, ...]
    translated_title: str | None = None
    title_notes: tuple[str, ...] = ()
    translated_title_notes: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class ChapterStart:
    sentence_index: int
    title: str
    lines: tuple[str, ...] = ()
    line_marks: tuple[Marks, ...] = ()

    @property
    def notes(self) -> tuple[str, ...]:
        return tuple(note for marks in self.line_marks for note in note_ids(marks))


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
    marks: tuple[Marks, ...] = ()
    notes: Notes = field(default_factory=dict)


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
