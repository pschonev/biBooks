import io
import json
import uuid
import zipfile
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from importlib.resources import files
from pathlib import Path

import msgspec
from jinja2 import Environment, PackageLoader

from bibooks.domain import AlignedPair, BookMeta, Chapter, Cover, Layout, display_text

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
    "vertical": "vertical.css",
    "side-by-side": "side_by_side.css",
}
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
class ChapterView:
    number: int
    file: str
    title: str
    rows: tuple[tuple[str, str], ...]


def cover_view(cover: Cover) -> CoverView:
    extension = COVER_EXTENSIONS.get(cover.media_type)
    if extension is None:
        msg = f"Unsupported cover image type {cover.media_type!r}; use JPEG, PNG, GIF, SVG or WebP"
        raise ValueError(msg)
    return CoverView(f"cover{extension}", cover.media_type, cover.data)


def read_asset(name: str) -> bytes:
    return (files("bibooks") / "assets" / name).read_bytes()


def chapter_views(chapters: Sequence[Chapter]) -> list[ChapterView]:
    return [
        ChapterView(
            number=n,
            file=f"chapter_{n:03d}.xhtml",
            title=chapter.title,
            rows=tuple((display_text(p), p.target_text) for p in chapter.pairs),
        )
        for n, chapter in enumerate(chapters, start=1)
    ]


def book_identifier(meta: BookMeta) -> str:
    return str(uuid.uuid5(IDENTIFIER_NAMESPACE, json.dumps([meta.title, meta.author])))


def render_epub(
    chapters: Sequence[Chapter],
    meta: BookMeta,
    layout: Layout,
    modified: datetime,
) -> dict[str, bytes]:
    """Render all EPUB files as a mapping of archive path to content."""
    if not chapters:
        msg = "Cannot build an EPUB without chapters"
        raise ValueError(msg)
    views = chapter_views(chapters)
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
            .render(**context, **extra)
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
        rendered[f"{OEBPS}/{view.file}"] = render("chapter.xhtml.jinja", chapter=view)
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
