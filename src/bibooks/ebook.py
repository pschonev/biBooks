import io
import json
import uuid
import zipfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from importlib.resources import files
from pathlib import Path

import msgspec
from jinja2 import Environment, PackageLoader
from markupsafe import Markup

from bibooks.domain import (
    AlignedPair,
    BookMeta,
    Chapter,
    Cover,
    Layout,
    Mark,
    Marks,
    Notes,
    RichText,
    TranslationOptions,
    display_text,
)
from bibooks.marks import display_marks, join_marks
from bibooks.markup import BookSide, ChapterNotes, NoteView

MIMETYPE = b"application/epub+zip"
COVER_EXTENSIONS: Mapping[str, str] = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/gif": ".gif",
    "image/svg+xml": ".svg",
    "image/webp": ".webp",
}
OEBPS = "OEBPS"
CSS_FILES: Mapping[Layout, str] = {
    "alternating": "alternating.css",
    "side-by-side": "side_by_side.css",
    "footnotes": "alternating.css",
}
SHORT_SIDE_MAX_CHARS = 60
JOINED_PAIR_MAX_CHARS = 300
ALIGNMENT_JSON_SUFFIX = ".align.json"
IDENTIFIER_NAMESPACE = uuid.NAMESPACE_URL
ZIP_TIMESTAMP = (1980, 1, 1, 0, 0, 0)

ENVIRONMENT = Environment(
    loader=PackageLoader("bibooks", "assets"),
    autoescape=True,
    trim_blocks=True,
    lstrip_blocks=True,
)


@dataclass(frozen=True, slots=True)
class CoverView:
    file: str
    media_type: str
    data: bytes


@dataclass(frozen=True, slots=True)
class BookNotes:
    """The notes that the marks of each side refer to."""

    source: Notes = field(default_factory=dict)
    target: Notes = field(default_factory=dict)


NO_NOTES = BookNotes()
DEFAULT_TRANSLATION = TranslationOptions()


@dataclass(frozen=True, slots=True)
class RowView:
    source: Markup
    target: Markup
    source_class: str
    target_class: str


@dataclass(frozen=True, slots=True)
class ChapterView:
    number: int
    file: str
    title: str
    heading: Markup
    translated_heading: Markup | None
    rows: tuple[RowView, ...]
    notes: tuple[NoteView, ...]


def cover_view(cover: Cover) -> CoverView:
    extension = COVER_EXTENSIONS.get(cover.media_type)
    if extension is None:
        msg = f"Unsupported cover image type {cover.media_type!r}; use JPEG, PNG, GIF, SVG or WebP"
        raise ValueError(msg)
    return CoverView(f"cover{extension}", cover.media_type, cover.data)


def read_asset(name: str) -> bytes:
    return (files("bibooks") / "assets" / name).read_bytes()


def join_text(first: str, second: str) -> str:
    return " ".join(part for part in (first, second) if part)


def is_short_pair(pair: AlignedPair) -> bool:
    return (
        len(pair.source_text.strip()) <= SHORT_SIDE_MAX_CHARS
        and len(pair.target_text.strip()) <= SHORT_SIDE_MAX_CHARS
    )


def merge_pairs(first: AlignedPair, second: AlignedPair) -> AlignedPair:
    has_display = first.source_display is not None or second.source_display is not None
    return AlignedPair(
        source_indices=first.source_indices + second.source_indices,
        target_indices=first.target_indices + second.target_indices,
        source_text=join_text(first.source_text, second.source_text),
        target_text=join_text(first.target_text, second.target_text),
        score=min(first.score, second.score),
        source_display=(
            join_text(display_text(first), display_text(second))
            if has_display
            else None
        ),
        source_marks=join_marks(
            first.source_text,
            first.source_marks,
            second.source_text,
            second.source_marks,
        ),
        target_marks=join_marks(
            first.target_text,
            first.target_marks,
            second.target_text,
            second.target_marks,
        ),
    )


def join_short_pairs(pairs: Sequence[AlignedPair]) -> tuple[AlignedPair, ...]:
    """Merge each short pair into the pair before it while that stays under the length cap."""
    joined: list[AlignedPair] = []
    for pair in pairs:
        previous = joined[-1] if joined else None
        if (
            previous is not None
            and is_short_pair(pair)
            and len(previous.source_text) + len(previous.target_text)
            < JOINED_PAIR_MAX_CHARS
        ):
            joined[-1] = merge_pairs(previous, pair)
        else:
            joined.append(pair)
    return tuple(joined)


def join_short_chapters(chapters: Sequence[Chapter]) -> list[Chapter]:
    """Join short pairs within each chapter, never across chapter boundaries."""
    return [replace(c, pairs=join_short_pairs(c.pairs)) for c in chapters]


def layout_css(layout: Layout) -> str:
    return read_asset(CSS_FILES[layout]).decode("utf-8")


def render_preview(
    chapters: Sequence[Chapter],
    source_language: str,
    target_language: str,
    layout: Layout,
    notes: BookNotes = NO_NOTES,
    *,
    translation: TranslationOptions = DEFAULT_TRANSLATION,
) -> str:
    """Chapters one after another as a standalone HTML page with the layout's CSS inlined."""
    return ENVIRONMENT.get_template("chapter.xhtml.jinja").render(
        src_lang=source_language,
        tgt_lang=target_language,
        chapters=chapter_views(
            chapters,
            source_language,
            target_language,
            notes,
            translation if layout == "footnotes" else None,
        ),
        inline_css=layout_css(layout),
        preview_translations=layout == "footnotes",
    )


def row_class(name: str, marks: Marks) -> str:
    """CSS classes of one side of a pair; only its first sentence decides about them."""
    leading = {m.kind for m in marks if m.start == 0}
    if "h" in leading:
        return f"{name} heading"
    return f"{name} para" if "p" in leading else name


def row_view(
    pair: AlignedPair,
    source: BookSide,
    target: BookSide,
    notes: ChapterNotes,
) -> RowView:
    shown = display_text(pair)
    marks = display_marks(pair.source_text, shown, pair.source_marks)
    original, translated = notes.bilingual(
        source,
        target,
        RichText(shown, marks),
        RichText(pair.target_text, pair.target_marks),
    )
    return RowView(
        source=original,
        target=translated,
        source_class=row_class("src", marks),
        target_class=row_class("tgt", pair.target_marks),
    )


def title_text(title: str, notes: tuple[str, ...]) -> RichText:
    end = len(title)
    return RichText(title, tuple(Mark("note", end, end, note) for note in notes))


def chapter_view(
    number: int,
    chapter: Chapter,
    source: BookSide,
    target: BookSide,
    options: TranslationOptions | None,
) -> ChapterView:
    notes = ChapterNotes(number, options)
    heading, translated = notes.bilingual(
        source,
        target,
        title_text(chapter.title, chapter.title_notes),
        title_text(chapter.translated_title, chapter.translated_title_notes)
        if chapter.translated_title
        else RichText(""),
    )
    return ChapterView(
        number=number,
        file=f"chapter_{number:03d}.xhtml",
        title=chapter.title,
        heading=heading,
        translated_heading=translated or None,
        rows=tuple(row_view(p, source, target, notes) for p in chapter.pairs),
        notes=tuple(notes.views()),
    )


def chapter_views(
    chapters: Sequence[Chapter],
    source_language: str,
    target_language: str,
    notes: BookNotes,
    options: TranslationOptions | None,
) -> list[ChapterView]:
    source = BookSide(source_language, notes.source)
    target = BookSide(target_language, notes.target)
    return [
        chapter_view(n, chapter, source, target, options)
        for n, chapter in enumerate(chapters, start=1)
    ]


def book_identifier(meta: BookMeta) -> str:
    return str(uuid.uuid5(IDENTIFIER_NAMESPACE, json.dumps([meta.title, meta.author])))


def render_epub(
    chapters: Sequence[Chapter],
    meta: BookMeta,
    layout: Layout,
    modified: datetime,
    *,
    join_short: bool = False,
    notes: BookNotes = NO_NOTES,
    translation: TranslationOptions = DEFAULT_TRANSLATION,
) -> dict[str, bytes]:
    """Render all EPUB files as a mapping of archive path to content."""
    if not chapters:
        msg = "Cannot build an EPUB without chapters"
        raise ValueError(msg)
    views = chapter_views(
        join_short_chapters(chapters) if join_short else chapters,
        meta.source_language,
        meta.target_language,
        notes,
        translation if layout == "footnotes" else None,
    )
    cover = None if meta.cover is None else cover_view(meta.cover)
    context = {
        "title": meta.title,
        "author": meta.author,
        "year": meta.year,
        "publisher": meta.publisher,
        "description": meta.description,
        "cover": cover,
        "src_lang": meta.source_language,
        "tgt_lang": meta.target_language,
        "identifier": book_identifier(meta),
        "modified": modified.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "chapters": views,
    }

    def render(template: str, **extra: object) -> bytes:
        return (
            ENVIRONMENT.get_template(template)
            .render(**(context | extra))
            .encode("utf-8")
        )

    rendered = {
        "META-INF/container.xml": read_asset("container.xml"),
        f"{OEBPS}/content.opf": render("content.opf.jinja"),
        f"{OEBPS}/nav.xhtml": render("nav.xhtml.jinja"),
        f"{OEBPS}/toc.ncx": render("toc.ncx.jinja"),
        f"{OEBPS}/style.css": read_asset(CSS_FILES[layout]),
    }
    if cover is not None:
        rendered[f"{OEBPS}/cover.xhtml"] = render("cover.xhtml.jinja")
        rendered[f"{OEBPS}/{cover.file}"] = cover.data
    for view in views:
        rendered[f"{OEBPS}/{view.file}"] = render(
            "chapter.xhtml.jinja", chapters=[view]
        )
    return rendered


def epub_bytes(files_by_path: Mapping[str, bytes]) -> bytes:
    """Zip files into an EPUB container with the uncompressed mimetype entry first."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr(zip_entry("mimetype", zipfile.ZIP_STORED), MIMETYPE)
        for name, content in files_by_path.items():
            archive.writestr(zip_entry(name, zipfile.ZIP_DEFLATED), content)
    return buffer.getvalue()


def zip_entry(name: str, compress_type: int) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name, date_time=ZIP_TIMESTAMP)
    info.compress_type = compress_type
    return info


def write_epub(path: Path, files_by_path: Mapping[str, bytes]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(epub_bytes(files_by_path))


def alignment_json(pairs: Sequence[AlignedPair]) -> bytes:
    return msgspec.json.encode(list(pairs))


def alignment_json_path(epub_path: Path) -> Path:
    return epub_path.with_suffix(ALIGNMENT_JSON_SUFFIX)
