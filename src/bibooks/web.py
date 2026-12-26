"""Browser-facing API: pure functions over plain data, called from Pyodide."""

from collections.abc import Buffer, Sequence
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

import msgspec
import numpy as np

from bibooks.aligners.vecalign import MIN_MAX_SIZE, VecalignAligner, vecalign_overlaps
from bibooks.core import QualityReport, align_by_chapters, split_chapters, summarize
from bibooks.domain import (
    AlignedPair,
    BookMeta,
    Chapter,
    Layout,
    Marks,
    Notes,
    TranslationOptions,
    upgrade_layout,
)
from bibooks.ebook import (
    BookNotes,
    alignment_json,
    epub_bytes,
    join_short_chapters,
    render_epub,
    render_preview,
)
from bibooks.embeddings.precomputed import PrecomputedEmbeddings
from bibooks.extract import extract_text, filter_sentences
from bibooks.project import (
    ChapterStartDTO,
    ProjectFile,
    ProjectMetadata,
    ProjectPair,
    ProjectSettings,
    ProjectSide,
    chapter_start_from_dto,
    decode_cover,
    dump_project,
    encode_cover,
    load_project,
    project_notes,
    project_to_meta,
    project_to_pairs,
    source_chapter_starts,
    target_chapter_starts,
)

PREVIEW_MAX_PAIRS = 40


class PairDTO(msgspec.Struct, frozen=True):
    source_indices: list[int]
    target_indices: list[int]
    source_text: str
    target_text: str
    score: float
    source_display: str | None = None
    source_marks: Marks = ()
    target_marks: Marks = ()


class BookRequest(msgspec.Struct, frozen=True, kw_only=True):
    title: str
    author: str
    source_language: str
    target_language: str
    chapter_regex: str | None = None
    layout: Layout = "alternating"
    translation: TranslationOptions = TranslationOptions()
    join_short_pairs: bool = False
    year: str | None = None
    publisher: str | None = None
    description: str | None = None
    cover_media_type: str | None = None
    cover_base64: str | None = None
    chapter_starts: list[ChapterStartDTO] = msgspec.field(default_factory=list)
    target_chapter_starts: list[ChapterStartDTO] = msgspec.field(default_factory=list)
    source_notes: Notes = msgspec.field(default_factory=dict)
    target_notes: Notes = msgspec.field(default_factory=dict)


class MetadataDTO(msgspec.Struct, frozen=True):
    title: str | None
    author: str | None
    language: str | None
    date: str | None
    publisher: str | None
    description: str | None
    cover_media_type: str | None
    cover_base64: str | None
    gutenberg: bool


class ExtractedDTO(msgspec.Struct, frozen=True):
    sentences: list[str]
    chapter_starts: list[ChapterStartDTO]
    metadata: MetadataDTO
    removed_sentences: int
    marks: list[Marks] = msgspec.field(default_factory=list)
    notes: Notes = msgspec.field(default_factory=dict)


class QualityReportDTO(msgspec.Struct, frozen=True):
    pair_count: int
    unmatched_count: int
    unmatched_share: float
    median_score: float
    p90_score: float
    longest_unmatched_run: tuple[int, int]
    warnings: list[str]


def load_book_request(data: str | bytes) -> BookRequest:
    """Decode a book request, accepting the legacy layout name "vertical"."""
    return msgspec.convert(upgrade_layout(msgspec.json.decode(data)), BookRequest)


def pair_to_dto(pair: AlignedPair) -> PairDTO:
    return PairDTO(
        source_indices=list(pair.source_indices),
        target_indices=list(pair.target_indices),
        source_text=pair.source_text,
        target_text=pair.target_text,
        score=pair.score,
        source_display=pair.source_display,
        source_marks=pair.source_marks,
        target_marks=pair.target_marks,
    )


def pair_from_dto(dto: PairDTO) -> AlignedPair:
    return AlignedPair(
        source_indices=tuple(dto.source_indices),
        target_indices=tuple(dto.target_indices),
        source_text=dto.source_text,
        target_text=dto.target_text,
        score=dto.score,
        source_display=dto.source_display,
        source_marks=dto.source_marks,
        target_marks=dto.target_marks,
    )


def extract_file(path: str, language: str) -> list[str]:
    """Sentences of a .txt or .epub file in the (Pyodide) filesystem."""
    return list(extract_text(Path(path), language).sentences)


def extract_book(path: str, language: str, *, auto_clean: bool = True) -> ExtractedDTO:
    """Sentences, chapter starts and metadata of a .txt or .epub file in the (Pyodide) filesystem.

    With auto_clean, also reports how many sentences of boilerplate were removed.
    """
    book = Path(path)
    extracted = extract_text(book, language, auto_clean=auto_clean)
    removed = 0
    if auto_clean:
        untrimmed = extract_text(book, language, auto_clean=False)
        removed = len(untrimmed.sentences) - len(extracted.sentences)
    metadata = extracted.metadata
    cover_media_type, cover_base64 = encode_cover(metadata.cover)
    return ExtractedDTO(
        sentences=list(extracted.sentences),
        chapter_starts=[
            ChapterStartDTO(
                sentence_index=c.sentence_index,
                title=c.title,
                lines=list(c.lines),
                line_marks=list(c.line_marks),
            )
            for c in extracted.chapter_starts
        ],
        metadata=MetadataDTO(
            title=metadata.title,
            author=metadata.author,
            language=metadata.language,
            date=metadata.date,
            publisher=metadata.publisher,
            description=metadata.description,
            cover_media_type=cover_media_type,
            cover_base64=cover_base64,
            gutenberg=extracted.gutenberg,
        ),
        removed_sentences=removed,
        marks=list(extracted.marks),
        notes=extracted.notes,
    )


def clean_sentences(
    sentences: Sequence[str],
    skip_start: int,
    skip_end: int,
    drop_regex: str | None,
) -> list[str]:
    return filter_sentences(sentences, skip_start, skip_end, drop_regex)


def overlaps(source: Sequence[str], target: Sequence[str], max_size: int) -> list[str]:
    """Every text the browser has to embed before aligning."""
    if not source or not target:
        msg = "Both texts need at least one sentence"
        raise ValueError(msg)
    if max_size < MIN_MAX_SIZE:
        msg = f"max_size must be at least {MIN_MAX_SIZE}, got {max_size}"
        raise ValueError(msg)
    return vecalign_overlaps(source, target, max_size)


def align(
    source: Sequence[str],
    target: Sequence[str],
    overlap_texts: Sequence[str],
    embeddings: Buffer,
    dim: int,
    max_size: int,
    source_starts: Sequence[int] = (),
    target_starts: Sequence[int] = (),
) -> list[PairDTO]:
    """Align with float32 embeddings, one row of `dim` values per overlap text."""
    flat = np.frombuffer(embeddings, dtype=np.float32)
    if dim <= 0 or flat.size != len(overlap_texts) * dim:
        msg = (
            f"embeddings hold {flat.size} values, "
            f"expected {len(overlap_texts)} texts x {dim} dimensions"
        )
        raise ValueError(msg)
    vectors = dict(zip(overlap_texts, flat.reshape(-1, dim), strict=True))
    pairs = align_by_chapters(
        source,
        target,
        source_starts,
        target_starts,
        PrecomputedEmbeddings(vectors),
        VecalignAligner(max_size=max_size),
    )
    return [pair_to_dto(p) for p in pairs]


def report_to_dto(report: QualityReport) -> QualityReportDTO:
    return QualityReportDTO(
        pair_count=report.pair_count,
        unmatched_count=report.unmatched_count,
        unmatched_share=report.unmatched_share,
        median_score=report.median_score,
        p90_score=report.p90_score,
        longest_unmatched_run=report.longest_unmatched_run,
        warnings=list(report.warnings),
    )


def summary(pairs: Sequence[PairDTO]) -> QualityReportDTO:
    """Quality figures and warnings for an alignment."""
    return report_to_dto(summarize([pair_from_dto(p) for p in pairs]))


def request_chapters(
    pairs: Sequence[PairDTO],
    source_sentences: Sequence[str],
    request: BookRequest,
) -> list[Chapter]:
    return split_chapters(
        [pair_from_dto(p) for p in pairs],
        source_sentences,
        request.chapter_regex or None,
        request.title,
        [chapter_start_from_dto(c) for c in request.chapter_starts],
        [chapter_start_from_dto(c) for c in request.target_chapter_starts],
    )


def preview_html(
    pairs: Sequence[PairDTO],
    source_sentences: Sequence[str],
    request: BookRequest,
    *,
    max_pairs: int = PREVIEW_MAX_PAIRS,
) -> str:
    """Standalone HTML page of the book's first pairs across chapters, styled like the EPUB."""
    chapters = request_chapters(pairs, source_sentences, request)
    if request.join_short_pairs:
        chapters = join_short_chapters(chapters)
    if not chapters:
        msg = "Cannot preview a book without chapters"
        raise ValueError(msg)
    excerpt: list[Chapter] = []
    remaining = max_pairs
    for chapter in chapters:
        if remaining <= 0:
            break
        excerpt.append(replace(chapter, pairs=chapter.pairs[:remaining]))
        remaining -= len(chapter.pairs)
    return render_preview(
        excerpt,
        request.source_language,
        request.target_language,
        request.layout,
        BookNotes(request.source_notes, request.target_notes),
        translation=request.translation,
    )


def build_epub(
    pairs: Sequence[PairDTO],
    source_sentences: Sequence[str],
    request: BookRequest,
) -> bytes:
    chapters = request_chapters(pairs, source_sentences, request)
    meta = BookMeta(
        title=request.title,
        author=request.author,
        source_language=request.source_language,
        target_language=request.target_language,
        year=request.year,
        publisher=request.publisher,
        description=request.description,
        cover=decode_cover(request.cover_media_type, request.cover_base64),
    )
    return epub_bytes(
        render_epub(
            chapters,
            meta,
            request.layout,
            datetime.now(UTC),
            join_short=request.join_short_pairs,
            translation=request.translation,
            notes=BookNotes(request.source_notes, request.target_notes),
        )
    )


def alignment_json_bytes(pairs: Sequence[PairDTO]) -> bytes:
    return alignment_json([pair_from_dto(p) for p in pairs])


def project_from_state(
    metadata: ProjectMetadata,
    source: ProjectSide,
    target: ProjectSide,
    pairs: Sequence[PairDTO],
    settings: ProjectSettings,
) -> ProjectFile:
    """Assemble a project from the browser state; pairs keep their indices and scores, empty pairs are dropped."""
    return ProjectFile(
        metadata=metadata,
        source=source,
        target=target,
        alignment=[
            ProjectPair(source=p.source_indices, target=p.target_indices, score=p.score)
            for p in pairs
            if p.source_indices or p.target_indices
        ],
        settings=settings,
    )


def dump_project_json(project: ProjectFile) -> bytes:
    return dump_project(project)


def load_project_json(data: bytes) -> ProjectFile:
    return load_project(data)


def project_pairs(project: ProjectFile) -> list[PairDTO]:
    return [pair_to_dto(p) for p in project_to_pairs(project)]


def build_project_epub(project: ProjectFile) -> bytes:
    """EPUB of a project file: its sentences, alignment, chapters and metadata."""
    chapters = split_chapters(
        project_to_pairs(project),
        project.source.sentences,
        project.settings.chapter_regex or None,
        project.metadata.title,
        source_chapter_starts(project),
        target_chapter_starts(project),
    )
    return epub_bytes(
        render_epub(
            chapters,
            project_to_meta(project),
            project.settings.layout,
            datetime.now(UTC),
            join_short=project.settings.join_short_pairs,
            translation=project.settings.translation,
            notes=project_notes(project),
        )
    )
