"""Versioned `.bibooks.json` project files: a self-contained, editable alignment."""

import base64
from collections.abc import Sequence
from itertools import pairwise
from typing import Literal

import msgspec

from bibooks.core import join_sentences
from bibooks.domain import (
    AlignedPair,
    BookMeta,
    ChapterStart,
    Cover,
    Layout,
    Marks,
    Notes,
    TranslationOptions,
    upgrade_layout,
)
from bibooks.ebook import BookNotes
from bibooks.marks import SideFormat, format_pairs

MANUAL_SCORE = 1.0
DEFAULT_MAX_ALIGNMENT_SIZE = 8
DEFAULT_AUTHOR = "Unknown"


class SkipStart(msgspec.Struct, frozen=True, tag="skip_start"):
    n: int


class SkipEnd(msgspec.Struct, frozen=True, tag="skip_end"):
    n: int


class DropRegex(msgspec.Struct, frozen=True, tag="drop_regex"):
    pattern: str


class DeleteSentences(msgspec.Struct, frozen=True, tag="delete_sentences"):
    indices: list[int]


class EditSentence(msgspec.Struct, frozen=True, tag="edit_sentence"):
    index: int
    text: str


class MergeSentences(msgspec.Struct, frozen=True, tag="merge_sentences"):
    index: int


class SplitSentence(msgspec.Struct, frozen=True, tag="split_sentence"):
    index: int
    at: int


class MarkChapter(msgspec.Struct, frozen=True, tag="mark_chapter"):
    index: int
    title: str


class UnmarkChapter(msgspec.Struct, frozen=True, tag="unmark_chapter"):
    index: int
    restored: int = 0


class RestoreSentences(msgspec.Struct, frozen=True, tag="restore_sentences"):
    indices: list[int]


class TitleChapter(msgspec.Struct, frozen=True, tag="title_chapter"):
    indices: list[int]
    title: str


CleanupStep = (
    SkipStart
    | SkipEnd
    | DropRegex
    | DeleteSentences
    | EditSentence
    | MergeSentences
    | SplitSentence
    | MarkChapter
    | UnmarkChapter
    | RestoreSentences
    | TitleChapter
)


class ChapterStartDTO(msgspec.Struct, frozen=True, kw_only=True):
    sentence_index: int
    title: str
    lines: list[str] = msgspec.field(default_factory=list)
    line_marks: list[Marks] = msgspec.field(default_factory=list)


class DeletedLineDTO(msgspec.Struct, frozen=True, kw_only=True, omit_defaults=True):
    position: int
    text: str
    marks: Marks = ()


class ProjectSide(msgspec.Struct, frozen=True, kw_only=True):
    language: str
    file_name: str | None = None
    original_text: str = ""
    cleanup: list[CleanupStep] = msgspec.field(default_factory=list)
    sentences: list[str]
    chapter_starts: list[ChapterStartDTO] = msgspec.field(default_factory=list)
    deleted: list[DeletedLineDTO] = msgspec.field(default_factory=list)
    marks: list[Marks] = msgspec.field(default_factory=list)
    notes: Notes = msgspec.field(default_factory=dict)


class ProjectPair(msgspec.Struct, frozen=True, kw_only=True):
    source: list[int]
    target: list[int]
    score: float | None = None
    manual: bool = False
    approved: bool = False


class ProjectMetadata(msgspec.Struct, frozen=True, kw_only=True):
    title: str
    author: str | None = None
    year: str | None = None
    publisher: str | None = None
    description: str | None = None
    cover_media_type: str | None = None
    cover_base64: str | None = None
    source_language: str
    target_language: str


class ProjectSettings(msgspec.Struct, frozen=True, kw_only=True):
    layout: Layout = "alternating"
    translation: TranslationOptions = TranslationOptions()
    max_alignment_size: int = DEFAULT_MAX_ALIGNMENT_SIZE
    chapter_regex: str | None = None
    stress: bool = False
    join_short_pairs: bool = False


class ProjectFile(msgspec.Struct, frozen=True, kw_only=True):
    version: Literal[1] = 1
    metadata: ProjectMetadata
    source: ProjectSide
    target: ProjectSide
    alignment: list[ProjectPair]
    settings: ProjectSettings = msgspec.field(default_factory=ProjectSettings)


def check_side(name: str, groups: Sequence[Sequence[int]], count: int) -> None:
    """Every index 0..count-1 appears once, ascending across and consecutive within groups."""
    expected = 0
    for number, indices in enumerate(groups):
        where = f"alignment pair {number}"
        for index in indices:
            if not 0 <= index < count:
                msg = f"{where}: {name} index {index} is outside 0..{count - 1}"
                raise ValueError(msg)
        if any(b != a + 1 for a, b in pairwise(indices)):
            msg = f"{where}: {name} indices {list(indices)} are not consecutive and increasing"
            raise ValueError(msg)
        if not indices:
            continue
        if indices[0] < expected:
            msg = f"{where}: {name} index {indices[0]} is a duplicate or out of order (next expected {expected})"
            raise ValueError(msg)
        if indices[0] > expected:
            msg = f"{where}: {name} indices {expected}..{indices[0] - 1} are missing or out of order"
            raise ValueError(msg)
        expected = indices[-1] + 1
    if expected < count:
        msg = f"{name} indices {expected}..{count - 1} are not in any pair"
        raise ValueError(msg)


def validate_alignment(
    pairs: Sequence[ProjectPair], n_source: int, n_target: int
) -> None:
    """Raise ValueError unless the pairs partition both sentence lists in reading order."""
    for number, pair in enumerate(pairs):
        if not pair.source and not pair.target:
            msg = f"alignment pair {number} has no source and no target sentences"
            raise ValueError(msg)
    check_side("source", [p.source for p in pairs], n_source)
    check_side("target", [p.target for p in pairs], n_target)


def validate_chapter_starts(side: ProjectSide, name: str) -> None:
    for start in side.chapter_starts:
        if not 0 <= start.sentence_index < len(side.sentences):
            msg = f"{name} chapter start {start.title!r} points to sentence {start.sentence_index}, outside 0..{len(side.sentences) - 1}"
            raise ValueError(msg)


def validate_deleted(side: ProjectSide, name: str) -> None:
    for line in side.deleted:
        if not 0 <= line.position <= len(side.sentences):
            msg = f"{name} deleted line {line.text!r} has position {line.position}, outside 0..{len(side.sentences)}"
            raise ValueError(msg)


def check_marks(text: str, marks: Marks, where: str) -> None:
    for mark in marks:
        if not 0 <= mark.start <= mark.end <= len(text):
            msg = f"{where}: formatting {mark.start}..{mark.end} is outside the text"
            raise ValueError(msg)


def validate_marks(side: ProjectSide, name: str) -> None:
    """Marks are absent or given for every sentence, and stay inside their text."""
    if side.marks and len(side.marks) != len(side.sentences):
        msg = f"{name} has formatting for {len(side.marks)} of {len(side.sentences)} sentences"
        raise ValueError(msg)
    for i, marks in enumerate(side.marks):
        check_marks(side.sentences[i], marks, f"{name} sentence {i}")
    for note, paragraphs in side.notes.items():
        for paragraph in paragraphs:
            check_marks(paragraph.text, paragraph.marks, f"{name} note {note}")


def validate_project(project: ProjectFile) -> None:
    validate_alignment(
        project.alignment, len(project.source.sentences), len(project.target.sentences)
    )
    validate_chapter_starts(project.source, "source")
    validate_chapter_starts(project.target, "target")
    validate_deleted(project.source, "source")
    validate_deleted(project.target, "target")
    validate_marks(project.source, "source")
    validate_marks(project.target, "target")


def load_project(data: bytes) -> ProjectFile:
    """Decode and validate a project file; raises msgspec.DecodeError or ValueError."""
    raw = upgrade_layout(msgspec.json.decode(data), "settings")
    project = msgspec.convert(raw, ProjectFile)
    validate_project(project)
    return project


def dump_project(project: ProjectFile) -> bytes:
    """Validate and encode a project with sorted keys, so equal projects give equal bytes."""
    validate_project(project)
    return msgspec.json.encode(project, order="sorted")


def project_to_pairs(project: ProjectFile) -> list[AlignedPair]:
    """Aligned pairs with their texts; pairs without a score (manual edits) get MANUAL_SCORE."""
    pairs = [
        AlignedPair(
            source_indices=tuple(p.source),
            target_indices=tuple(p.target),
            source_text=join_sentences(project.source.sentences, tuple(p.source)),
            target_text=join_sentences(project.target.sentences, tuple(p.target)),
            score=MANUAL_SCORE if p.score is None else p.score,
        )
        for p in project.alignment
    ]
    return format_pairs(pairs, side_format(project.source), side_format(project.target))


def side_format(side: ProjectSide) -> SideFormat:
    return SideFormat(side.sentences, side.marks)


def project_notes(project: ProjectFile) -> BookNotes:
    return BookNotes(project.source.notes, project.target.notes)


def source_chapter_starts(project: ProjectFile) -> tuple[ChapterStart, ...]:
    return chapter_starts(project.source)


def target_chapter_starts(project: ProjectFile) -> tuple[ChapterStart, ...]:
    return chapter_starts(project.target)


def chapter_starts(side: ProjectSide) -> tuple[ChapterStart, ...]:
    return tuple(chapter_start_from_dto(c) for c in side.chapter_starts)


def chapter_start_from_dto(dto: ChapterStartDTO) -> ChapterStart:
    return ChapterStart(
        dto.sentence_index, dto.title, tuple(dto.lines), tuple(dto.line_marks)
    )


def decode_cover(media_type: str | None, data_base64: str | None) -> Cover | None:
    if data_base64 is None:
        return None
    if media_type is None:
        msg = "A cover image needs a media type"
        raise ValueError(msg)
    return Cover(media_type, base64.b64decode(data_base64, validate=True))


def encode_cover(cover: Cover | None) -> tuple[str | None, str | None]:
    if cover is None:
        return None, None
    return cover.media_type, base64.b64encode(cover.data).decode("ascii")


def project_cover(metadata: ProjectMetadata) -> Cover | None:
    return decode_cover(metadata.cover_media_type, metadata.cover_base64)


def project_to_meta(project: ProjectFile) -> BookMeta:
    metadata = project.metadata
    return BookMeta(
        title=metadata.title,
        author=metadata.author or DEFAULT_AUTHOR,
        source_language=metadata.source_language,
        target_language=metadata.target_language,
        year=metadata.year,
        publisher=metadata.publisher,
        description=metadata.description,
        cover=project_cover(metadata),
    )
