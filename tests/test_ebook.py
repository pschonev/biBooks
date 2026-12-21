import io
import zipfile
from datetime import UTC, datetime
from pathlib import Path
from xml.etree import ElementTree as ET

import msgspec
import pytest

from bibooks.domain import AlignedPair, BookMeta, Chapter, Cover, Layout
from bibooks.ebook import (
    SHORT_SIDE_MAX_CHARS,
    alignment_json,
    alignment_json_path,
    epub_bytes,
    join_short_chapters,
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


def build(layout: Layout = "alternating") -> dict[str, bytes]:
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


def test_translated_title_follows_the_heading_in_the_target_language() -> None:
    chapters = [Chapter("One", PAIRS, "Eins & Co"), Chapter("Two", PAIRS[:1])]
    files = render_epub(chapters, META, "alternating", MODIFIED)
    first = ET.fromstring(files["OEBPS/chapter_001.xhtml"])  # noqa: S314
    (title,) = [
        p for p in first.iter(f"{XHTML_NS}p") if p.attrib.get("class") == "tgt-title"
    ]
    assert title.text == "Eins & Co"
    assert title.attrib["lang"] == "de"
    assert title.attrib["{http://www.w3.org/XML/1998/namespace}lang"] == "de"
    assert b"tgt-title" not in files["OEBPS/chapter_002.xhtml"]
    nav = files["OEBPS/nav.xhtml"].decode()
    assert "Eins" not in nav


def test_layout_selects_css() -> None:
    alternating = build("alternating")["OEBPS/style.css"]
    side_by_side = build("side-by-side")["OEBPS/style.css"]
    assert b"display: table" not in alternating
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
    files = render_epub(CHAPTERS, meta, "alternating", MODIFIED)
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
        render_epub(CHAPTERS, meta, "alternating", MODIFIED)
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
        render_epub(CHAPTERS, meta, "alternating", MODIFIED)


def pair(
    index: int, source: str, target: str, display: str | None = None
) -> AlignedPair:
    return AlignedPair((index,), (index,), source, target, 1.0, display)


def rows(chapters: list[Chapter]) -> list[list[tuple[str, str]]]:
    return [[(p.source_text, p.target_text) for p in c.pairs] for c in chapters]


def test_short_pairs_merge_into_the_pair_before() -> None:
    chapter = Chapter(
        "One",
        (
            pair(0, "He asked a long question about things.", "Er fragte lang."),
            pair(1, "- Yes.", "- Ja."),
            pair(2, "- No.", "- Nein."),
        ),
    )
    (joined,) = join_short_chapters([chapter])
    assert [(p.source_text, p.target_text) for p in joined.pairs] == [
        (
            "He asked a long question about things. - Yes. - No.",
            "Er fragte lang. - Ja. - Nein.",
        )
    ]
    assert joined.pairs[0].source_indices == (0, 1, 2)
    assert joined.pairs[0].target_indices == (0, 1, 2)


def test_long_pairs_are_not_merged() -> None:
    long_text = "x" * (SHORT_SIDE_MAX_CHARS + 1)
    chapter = Chapter(
        "One",
        (pair(0, "A.", "B."), pair(1, long_text, "C."), pair(2, "D.", long_text)),
    )
    assert len(join_short_chapters([chapter])[0].pairs) == 3


def test_merging_stops_at_the_length_cap() -> None:
    short = "y" * SHORT_SIDE_MAX_CHARS
    pairs = tuple(pair(i, short, short) for i in range(5))
    (joined,) = join_short_chapters([Chapter("One", pairs)])
    assert [len(p.source_indices) for p in joined.pairs] == [3, 2]


def test_short_pairs_never_merge_across_chapters() -> None:
    chapters = [
        Chapter("One", (pair(0, "A.", "B."),)),
        Chapter("Two", (pair(1, "C.", "D."),)),
    ]
    assert rows(join_short_chapters(chapters)) == [[("A.", "B.")], [("C.", "D.")]]


def test_merged_pairs_keep_the_stress_display() -> None:
    chapter = Chapter(
        "One",
        (
            pair(0, "Long enough source text.", "Target.", "Lóng enóugh"),
            pair(1, "Plain.", "Gloss."),
            pair(2, "Marked.", "Shown.", "Márked."),
        ),
    )
    (joined,) = join_short_chapters([chapter])
    assert len(joined.pairs) == 1
    assert joined.pairs[0].source_text == "Long enough source text. Plain. Marked."
    assert joined.pairs[0].source_display == "Lóng enóugh Plain. Márked."


def test_merging_empty_sides_leaves_no_double_spaces() -> None:
    chapter = Chapter(
        "One",
        (pair(0, "First.", ""), pair(1, "", "Zweite."), pair(2, "Third.", "")),
    )
    (joined,) = join_short_chapters([chapter])
    assert [(p.source_text, p.target_text) for p in joined.pairs] == [
        ("First. Third.", "Zweite.")
    ]


def test_join_short_changes_only_the_rendered_book() -> None:
    chapters = [Chapter("One", (pair(0, "A.", "B."), pair(1, "C.", "D.")))]
    plain = render_epub(chapters, META, "alternating", MODIFIED)
    joined = render_epub(chapters, META, "alternating", MODIFIED, join_short=True)
    assert plain["OEBPS/chapter_001.xhtml"].count(b'class="pair"') == 2
    assert joined["OEBPS/chapter_001.xhtml"].count(b'class="pair"') == 1
    assert len(chapters[0].pairs) == 2


def test_epub_bytes_is_valid_zip() -> None:
    with zipfile.ZipFile(io.BytesIO(epub_bytes(build()))) as archive:
        assert "OEBPS/content.opf" in archive.namelist()
