import io
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from xml.etree import ElementTree as ET

import msgspec
import pytest

from bibooks.domain import AlignedPair, BookMeta, Chapter, Cover, Layout
from bibooks.ebook import (
    alignment_json,
    alignment_json_path,
    epub_bytes,
    render_epub,
    write_epub,
)

MODIFIED = datetime(2025, 1, 1, tzinfo=UTC)
META = BookMeta("Tom & Jerry", "A <B>", "en", "de")
PAIRS = (
    AlignedPair((0,), (0,), "Fish & <chips>", "Fisch & Pommes", 1.0),
    AlignedPair((1,), (), "Only source", "", 0.0, source_display="Onĺy source"),
)
CHAPTERS = [Chapter("One", PAIRS), Chapter("Two", PAIRS[:1])]
XHTML_NS = "{http://www.w3.org/1999/xhtml}"


def build(layout: Layout = "vertical") -> dict[str, bytes]:
    return render_epub(CHAPTERS, META, layout, MODIFIED)


def test_archive_starts_with_stored_mimetype(tmp_path: Path) -> None:
    path = tmp_path / "book.epub"
    write_epub(path, build())
    with zipfile.ZipFile(path) as archive:
        first = archive.infolist()[0]
        assert first.filename == "mimetype"
        assert first.compress_type == zipfile.ZIP_STORED
        assert archive.read("mimetype") == b"application/epub+zip"
        assert archive.testzip() is None


def test_container_points_to_package_document() -> None:
    files = build()
    container = ET.fromstring(files["META-INF/container.xml"])  # noqa: S314
    rootfile = container.find(
        ".//{urn:oasis:names:tc:opendocument:xmlns:container}rootfile"
    )
    assert rootfile is not None
    assert rootfile.attrib["full-path"] in files


def test_all_xml_documents_parse_and_escape_text() -> None:
    files = build()
    for name, content in files.items():
        if name.endswith((".opf", ".xhtml", ".ncx", ".xml")):
            ET.fromstring(content)  # noqa: S314
    chapter = ET.fromstring(files["OEBPS/chapter_001.xhtml"])  # noqa: S314
    texts = [p.text for p in chapter.iter(f"{XHTML_NS}p")]
    assert texts == ["Fish & <chips>", "Fisch & Pommes", "Onĺy source"]
    assert b"Fish &amp; &lt;chips&gt;" in files["OEBPS/chapter_001.xhtml"]
    opf = ET.fromstring(files["OEBPS/content.opf"])  # noqa: S314
    assert opf.findtext(".//{http://purl.org/dc/elements/1.1/}title") == "Tom & Jerry"
    assert opf.findtext(".//{http://purl.org/dc/elements/1.1/}creator") == "A <B>"


def test_empty_side_is_omitted() -> None:
    chapter = ET.fromstring(build()["OEBPS/chapter_001.xhtml"])  # noqa: S314
    pairs = chapter.findall(f".//{XHTML_NS}div")
    assert len(pairs) == 2
    assert [p.attrib["class"] for p in pairs[1]] == ["src"]


def test_navigation_lists_every_chapter() -> None:
    files = build()
    nav = ET.fromstring(files["OEBPS/nav.xhtml"])  # noqa: S314
    links = [a.attrib["href"] for a in nav.iter(f"{XHTML_NS}a")]
    assert links == ["chapter_001.xhtml", "chapter_002.xhtml"]
    assert files["OEBPS/toc.ncx"].count(b"<navPoint") == 2


def test_layout_selects_css() -> None:
    vertical = build("vertical")["OEBPS/style.css"]
    side_by_side = build("side-by-side")["OEBPS/style.css"]
    assert b"display: table" not in vertical
    assert b"display: table" in side_by_side


def test_output_is_reproducible() -> None:
    assert epub_bytes(build()) == epub_bytes(build())


def test_alignment_json_round_trips(tmp_path: Path) -> None:
    decoded = msgspec.json.decode(alignment_json(PAIRS), type=list[AlignedPair])
    assert decoded == list(PAIRS)
    assert alignment_json_path(tmp_path / "book.epub") == tmp_path / "book.align.json"


def test_optional_metadata_and_cover_are_written_reproducibly() -> None:
    meta = BookMeta(
        "T",
        "A",
        "en",
        "de",
        year="1915",
        publisher="Pub & Co",
        description="About",
        cover=Cover("image/jpeg", b"JPEG"),
    )
    files = render_epub(CHAPTERS, meta, "vertical", MODIFIED)
    opf = ET.fromstring(files["OEBPS/content.opf"])  # noqa: S314
    dc = "{http://purl.org/dc/elements/1.1/}"
    assert opf.findtext(f".//{dc}date") == "1915"
    assert opf.findtext(f".//{dc}publisher") == "Pub & Co"
    assert opf.findtext(f".//{dc}description") == "About"
    ns = "{http://www.idpf.org/2007/opf}"
    items = {i.attrib["id"]: i.attrib for i in opf.iter(f"{ns}item")}
    assert items["cover-image"]["properties"] == "cover-image"
    assert items["cover-image"]["href"] == "cover.jpg"
    assert files["OEBPS/cover.jpg"] == b"JPEG"
    cover_meta = [m for m in opf.iter(f"{ns}meta") if m.attrib.get("name") == "cover"]
    assert cover_meta[0].attrib["content"] == "cover-image"
    assert next(r.attrib["idref"] for r in opf.iter(f"{ns}itemref")) == "cover"
    page = ET.fromstring(files["OEBPS/cover.xhtml"])  # noqa: S314
    assert next(page.iter(f"{XHTML_NS}img")).attrib["alt"]
    assert epub_bytes(files) == epub_bytes(
        render_epub(CHAPTERS, meta, "vertical", MODIFIED)
    )


def test_without_optional_metadata_no_cover_or_dates_are_written() -> None:
    files = build()
    assert "OEBPS/cover.xhtml" not in files
    opf = files["OEBPS/content.opf"].decode()
    assert "dc:date" not in opf
    assert "cover" not in opf


def test_unsupported_cover_type_is_rejected() -> None:
    meta = BookMeta("T", "A", "en", "de", cover=Cover("image/bmp", b"x"))
    with pytest.raises(ValueError, match="cover image type"):
        render_epub(CHAPTERS, meta, "vertical", MODIFIED)


def test_epub_bytes_is_valid_zip() -> None:
    with zipfile.ZipFile(io.BytesIO(epub_bytes(build()))) as archive:
        assert "OEBPS/content.opf" in archive.namelist()
