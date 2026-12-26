import logging
import mimetypes
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path

from bibooks.config import (
    AlignmentConfig,
    AppConfig,
    BookConfig,
    OutputConfig,
    SourceConfig,
)
from bibooks.core import (
    AlignerBackend,
    QualityReport,
    align_by_chapters,
    make_aligner,
    make_embedder,
    split_chapters,
    summarize,
)
from bibooks.domain import (
    AlignedPair,
    BookMeta,
    ChapterStart,
    Cover,
    ExtractedText,
)
from bibooks.ebook import (
    NO_NOTES,
    BookNotes,
    alignment_json,
    alignment_json_path,
    render_epub,
    write_epub,
)
from bibooks.extract import apply_cleaning, extract_text
from bibooks.marks import SideFormat, format_pairs
from bibooks.project import (
    DEFAULT_AUTHOR,
    load_project,
    project_notes,
    project_to_meta,
    project_to_pairs,
    source_chapter_starts,
    target_chapter_starts,
)
from bibooks.stress import stress_pairs

logger = logging.getLogger(__name__)

STRESS_LANGUAGE = "ru"


def check_stress(language: str, *, stress: bool) -> None:
    if stress and language != STRESS_LANGUAGE:
        msg = f"Stress marks are only supported for Russian sources, not {language!r}"
        raise ValueError(msg)


def check_config(config: AppConfig) -> None:
    if config.target.stress:
        msg = "Stress marks are only supported on the source text"
        raise ValueError(msg)
    check_stress(config.source.language, stress=config.source.stress)


def read_cover_file(path: Path) -> Cover:
    media_type, _ = mimetypes.guess_type(path)
    if media_type is None or not media_type.startswith("image/"):
        msg = f"Cannot tell the image type of cover file {path}"
        raise ValueError(msg)
    return Cover(media_type, path.read_bytes())


def resolve_meta(
    book: BookConfig,
    source_path: Path,
    source: ExtractedText,
    languages: tuple[str, str],
) -> BookMeta:
    """Book settings, falling back to the source EPUB's metadata (never its date) and then to defaults."""
    found = source.metadata
    return BookMeta(
        title=book.title or found.title or source_path.stem,
        author=book.author or found.author or DEFAULT_AUTHOR,
        source_language=languages[0],
        target_language=languages[1],
        year=book.year,
        publisher=book.publisher or found.publisher,
        description=book.description or found.description,
        cover=read_cover_file(book.cover) if book.cover else found.cover,
    )


def extract_cleaned(path: Path, side: SourceConfig) -> ExtractedText:
    """Extract a side and apply its configured cleaning."""
    return apply_cleaning(
        extract_text(path, side.language),
        side.skip_start,
        side.skip_end,
        side.drop_regex,
    )


def log_quality(report: QualityReport) -> None:
    logger.info(
        "Alignment: %d pairs, %d unmatched (%.1f%%), median score %.2f, p90 %.2f, longest unmatched run %d",
        report.pair_count,
        report.unmatched_count,
        report.unmatched_share * 100,
        report.median_score,
        report.p90_score,
        report.longest_unmatched_run[0],
    )
    for warning in report.warnings:
        logger.warning("%s", warning)


def align_book(
    source: ExtractedText,
    target: ExtractedText,
    aligner: AlignerBackend,
    config: AlignmentConfig,
) -> list[AlignedPair]:
    """Embed and align two texts chapter by chapter where possible, then log the alignment quality."""
    logger.info(
        "Aligning %d source and %d target sentences",
        len(source.sentences),
        len(target.sentences),
    )
    pairs = align_by_chapters(
        source.sentences,
        target.sentences,
        [c.sentence_index for c in source.chapter_starts],
        [c.sentence_index for c in target.chapter_starts],
        make_embedder(config),
        aligner,
    )
    log_quality(summarize(pairs))
    return format_pairs(
        pairs,
        SideFormat(source.sentences, source.marks),
        SideFormat(target.sentences, target.marks),
    )


def render_book(
    pairs: Sequence[AlignedPair],
    source_sentences: Sequence[str],
    chapter_starts: Sequence[ChapterStart],
    target_starts: Sequence[ChapterStart],
    chapter_regex: str | None,
    meta: BookMeta,
    output: OutputConfig,
    *,
    stress: bool,
    notes: BookNotes = NO_NOTES,
) -> Path:
    """Split an alignment into chapters and write the EPUB (and optionally the alignment JSON)."""
    check_stress(meta.source_language, stress=stress)
    final_pairs = stress_pairs(pairs) if stress else list(pairs)
    chapters = split_chapters(
        final_pairs,
        source_sentences,
        chapter_regex,
        meta.title,
        chapter_starts,
        target_starts,
    )
    files = render_epub(
        chapters,
        meta,
        output.layout,
        datetime.now(UTC),
        join_short=output.join_short_pairs,
        translation=output.translation,
        notes=notes,
    )
    write_epub(output.path, files)
    logger.info(
        "Wrote %s (%d chapters, %d pairs)",
        output.path,
        len(chapters),
        len(final_pairs),
    )
    if output.save_alignment_json:
        json_path = alignment_json_path(output.path)
        json_path.write_bytes(alignment_json(final_pairs))
        logger.info("Wrote %s", json_path)
    return output.path


def run(config: AppConfig) -> Path:
    """Extract, clean, align and render the configured book; return the EPUB path."""
    check_config(config)
    aligner = make_aligner(config.alignment)
    source = extract_cleaned(config.source.path, config.source)
    target = extract_cleaned(config.target.path, config.target)
    logger.info(
        "Found %d source and %d target chapter starts, %d source and %d target sentences",
        len(source.chapter_starts),
        len(target.chapter_starts),
        len(source.sentences),
        len(target.sentences),
    )
    meta = resolve_meta(
        config.book,
        config.source.path,
        source,
        (config.source.language, config.target.language),
    )
    pairs = align_book(source, target, aligner, config.alignment)
    return render_book(
        pairs,
        source.sentences,
        source.chapter_starts,
        target.chapter_starts,
        config.book.chapter_regex,
        meta,
        config.output,
        stress=config.source.stress,
        notes=BookNotes(source.notes, target.notes),
    )


def run_project(
    project_path: Path,
    output_path: Path,
    *,
    stress: bool,
    save_alignment_json: bool,
    join_short_pairs: bool = False,
) -> Path:
    """Render the EPUB of a project file without aligning again."""
    project = load_project(project_path.read_bytes())
    return render_book(
        project_to_pairs(project),
        project.source.sentences,
        source_chapter_starts(project),
        target_chapter_starts(project),
        project.settings.chapter_regex,
        project_to_meta(project),
        OutputConfig(
            path=output_path,
            layout=project.settings.layout,
            translation=project.settings.translation,
            join_short_pairs=join_short_pairs or project.settings.join_short_pairs,
            save_alignment_json=save_alignment_json,
        ),
        stress=stress or project.settings.stress,
        notes=project_notes(project),
    )
