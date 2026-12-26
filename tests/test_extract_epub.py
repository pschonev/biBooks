from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

import pytest

from bibooks.domain import ChapterStart, Cover
from bibooks.extract import extract_text

START = "*** START OF THE PROJECT GUTENBERG EBOOK TEST ***"
END = "*** END OF THE PROJECT GUTENBERG EBOOK TEST ***"
BODY_ONE = "First body sentence. Second body sentence."
BODY_TWO = "Third body sentence. Fourth body sentence."


@dataclass(frozen=True, slots=True)
class EpubKit:
    make_epub: Callable[..., Path]
    page: Callable[[str], str]
    ncx: Callable[[Sequence[tuple[str, str]]], str]
    nav: Callable[[Sequence[tuple[str, str]]], str]


def chapter_document(kit: EpubKit) -> str:
    return kit.page(
        f"""
        <h2 id="c1">One</h2><p>{BODY_ONE}</p>
        <h2 id="c2">Two</h2><p>{BODY_TWO}</p>
        """
    )


def test_spine_skips_cover_nonlinear_copyright_and_nav_documents(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "cover.xhtml": kit.page("<p>Cover words.</p>"),
            "ch1.xhtml": kit.page("<p>Real body one. Real body two.</p>"),
            "notes.xhtml": kit.page("<p>Footnote words.</p>"),
            "legal.xhtml": kit.page("<p>Legal words.</p>"),
        },
        nonlinear={"notes"},
        guide='<guide><reference type="copyright-page" href="legal.xhtml"/></guide>',
        toc_nav=kit.nav([("One", "ch1.xhtml")]),
    )
    assert extract_text(path, "en").sentences == ("Real body one.", "Real body two.")


def test_gutenberg_markers_are_trimmed_in_epub(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "pg-header.xhtml": kit.page(f"<p>Header junk.</p><p>{START}</p>"),
            "ch1.xhtml": kit.page("<p>Body one. Body two.</p>"),
            "pg-footer.xhtml": kit.page(f"<p>{END}</p><p>License text.</p>"),
        },
    )
    extracted = extract_text(path, "en")
    assert extracted.sentences == ("Body one.", "Body two.")
    assert extracted.chapter_starts == ()


def test_ncx_chapters_drop_title_page_contents_and_boilerplate_entries(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "pg-header.xhtml": kit.page(f"<p>Header junk.</p><p>{START}</p>"),
            "title.xhtml": kit.page("<h1>The Book</h1><p>Translated by Someone</p>"),
            "contents.xhtml": kit.page(
                '<h2 id="contents">Contents</h2><p>One</p><p>Two</p>'
            ),
            "body.xhtml": chapter_document(kit),
            "pg-footer.xhtml": kit.page(f"<p>{END}</p><p>License text.</p>"),
        },
        toc_ncx=kit.ncx(
            [
                ("Header", "pg-header.xhtml"),
                ("The Book", "title.xhtml"),
                ("Contents", "contents.xhtml#contents"),
                ("One", "body.xhtml#c1"),
                ("Two", "body.xhtml#c2"),
                ("License", "pg-footer.xhtml"),
            ]
        ),
    )
    extracted = extract_text(path, "en")
    assert extracted.sentences == (
        "The Book",
        "Translated by Someone",
        "First body sentence.",
        "Second body sentence.",
        "Third body sentence.",
        "Fourth body sentence.",
    )
    assert extracted.chapter_starts == (
        ChapterStart(0, "One", ("One",)),
        ChapterStart(4, "Two", ("Two",)),
    )


def test_ncx_label_covering_two_headings_is_used_as_title(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "body.xhtml": kit.page(
                f"""
                <h2 id="a">Chapter One.</h2><h2>Down the Hole.</h2><p>{BODY_ONE}</p>
                <h2 id="b">Chapter Two.</h2><p>{BODY_TWO}</p>
                """
            ),
        },
        toc_ncx=kit.ncx(
            [
                ("Chapter One. Down the Hole.", "body.xhtml#a"),
                ("Chapter Two.", "body.xhtml#b"),
            ]
        ),
    )
    starts = extract_text(path, "en").chapter_starts
    assert [(s.sentence_index, s.title) for s in starts] == [
        (0, "Chapter One. Down the Hole."),
        (2, "Chapter Two."),
    ]
    assert [s.lines for s in starts] == [
        ("Chapter One.", "Down the Hole."),
        ("Chapter Two.",),
    ]


def test_toc_fragments_resolve_inside_one_document(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "body.xhtml": kit.page(
                f"""
                <p>Opening paragraph one. Opening paragraph two.</p>
                <p id="mid">{BODY_ONE}</p>
                <p>{BODY_TWO}</p>
                """
            ),
        },
        toc_ncx=kit.ncx([("Start", "body.xhtml"), ("Middle", "body.xhtml#mid")]),
    )
    starts = extract_text(path, "en").chapter_starts
    assert [(s.sentence_index, s.title) for s in starts] == [
        (0, "Start"),
        (2, "Middle"),
    ]
    assert all(s.lines == () for s in starts)


def test_epub3_nav_provides_chapters(tmp_path: Path, epub_kit: EpubKit) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {"body.xhtml": chapter_document(kit)},
        toc_nav=kit.nav([("Part One", "body.xhtml#c1"), ("Part Two", "body.xhtml#c2")]),
    )
    extracted = extract_text(path, "en")
    assert [c.title for c in extracted.chapter_starts] == ["Part One", "Part Two"]
    assert [c.lines for c in extracted.chapter_starts] == [("One",), ("Two",)]
    assert "One" not in extracted.sentences


@pytest.mark.parametrize("with_toc", [True, False])
def test_chapter_headings_leave_the_text_and_become_title_lines(
    tmp_path: Path, epub_kit: EpubKit, *, with_toc: bool
) -> None:
    kit = epub_kit
    headings = (
        "Chapter One. In which things begin",
        "Chapter Two. In which they go on",
    )
    targets = ("body.xhtml#c1", "body.xhtml#c2")
    toc = kit.nav(list(zip(headings, targets, strict=True))) if with_toc else None
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "body.xhtml": kit.page(
                f"""
                <h2 id="c1">{headings[0]}</h2><p>{BODY_ONE}</p>
                <h2 id="c2">{headings[1]}</h2><p>{BODY_TWO}</p>
                """
            )
        },
        toc_nav=toc,
    )
    extracted = extract_text(path, "en")
    assert extracted.sentences == (
        "First body sentence.",
        "Second body sentence.",
        "Third body sentence.",
        "Fourth body sentence.",
    )
    starts = extracted.chapter_starts
    assert [s.sentence_index for s in starts] == [0, 2]
    assert [s.title for s in starts] == list(headings)
    assert [" ".join(s.lines) for s in starts] == list(headings)


def test_title_page_entry_is_dropped_and_heading_before_body_is_kept(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "title.xhtml": kit.page(
                "<h1>THE METAMORPHOSIS</h1><p>A story by someone</p><p>1917</p>"
            ),
            "body.xhtml": kit.page(
                f"""
                <h2 id="c1">I.</h2><p>{BODY_ONE}</p>
                <h2 id="c2">II.</h2><p>{BODY_TWO}</p>
                <h2 id="c3">III.</h2><p>{BODY_ONE}</p>
                """
            ),
        },
        toc_ncx=kit.ncx(
            [
                ("The Metamorphosis", "title.xhtml"),
                ("I.", "body.xhtml#c1"),
                ("II.", "body.xhtml#c2"),
                ("III.", "body.xhtml#c3"),
            ]
        ),
    )
    extracted = extract_text(path, "en")
    assert extracted.sentences[:4] == (
        "THE METAMORPHOSIS",
        "A story by someone",
        "1917",
        "First body sentence.",
    )
    assert extracted.chapter_starts == (
        ChapterStart(0, "I.", ("I.",)),
        ChapterStart(5, "II.", ("II.",)),
        ChapterStart(7, "III.", ("III.",)),
    )


def test_unshaped_title_page_entry_is_dropped_despite_poem_before_chapter_one(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "title.xhtml": kit.page("<h1>Alice</h1><p>Leipzig</p>"),
            "poem.xhtml": kit.page(
                "<p>All in the golden afternoon</p><p>Full leisurely we glide</p>"
            ),
            "body.xhtml": kit.page(
                f"""
                <h2 id="c1">Erstes Kapitel.</h2><h2>Hinunter in den Bau.</h2>
                <p>{BODY_ONE}</p>
                <h2 id="c2">Zweites Kapitel.</h2><h2>Der Teich.</h2><p>{BODY_TWO}</p>
                """
            ),
        },
        toc_ncx=kit.ncx(
            [
                ("Leipzig", "title.xhtml#x"),
                ("Erstes Kapitel. Hinunter in den Bau.", "body.xhtml#c1"),
                ("Zweites Kapitel. Der Teich.", "body.xhtml#c2"),
            ]
        ),
    )
    starts = extract_text(path, "en").chapter_starts
    assert [(s.sentence_index, s.title) for s in starts] == [
        (0, "Erstes Kapitel. Hinunter in den Bau."),
        (6, "Zweites Kapitel. Der Teich."),
    ]


def test_chapter_shaped_entry_is_kept_before_a_short_opening_line(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "body.xhtml": kit.page(
                f"""
                <p>A Tale</p>
                <h2 id="c1">Chapter 1</h2><p>Yes.</p><p>{BODY_ONE}</p>
                <h2 id="c2">Chapter 2</h2><p>{BODY_TWO}</p>
                """
            ),
        },
        toc_ncx=kit.ncx(
            [("Chapter 1", "body.xhtml#c1"), ("Chapter 2", "body.xhtml#c2")]
        ),
    )
    starts = extract_text(path, "en").chapter_starts
    assert [(s.sentence_index, s.title) for s in starts] == [
        (0, "Chapter 1"),
        (4, "Chapter 2"),
    ]


def test_headings_are_the_fallback_and_consecutive_headings_merge(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    kit = epub_kit
    path = kit.make_epub(
        tmp_path / "book.epub",
        {
            "body.xhtml": kit.page(
                f"""
                <h2>Chapter One.</h2><h2>Down the Hole.</h2><p>{BODY_ONE}</p>
                <h2>Chapter Two.</h2><p>{BODY_TWO}</p>
                """
            ),
        },
    )
    starts = extract_text(path, "en").chapter_starts
    assert [(s.sentence_index, s.title) for s in starts] == [
        (0, "Chapter One. Down the Hole."),
        (2, "Chapter Two."),
    ]


def test_single_chapter_yields_no_chapter_starts(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    path = epub_kit.make_epub(
        tmp_path / "book.epub",
        {"body.xhtml": epub_kit.page(f"<h2>Only</h2><p>{BODY_ONE}</p>")},
    )
    assert extract_text(path, "en").chapter_starts == ()


def metadata_xml(cover: str) -> str:
    return (
        "<dc:title>Tom &amp; Jerry</dc:title><dc:creator>A. Author</dc:creator>"
        "<dc:language>en</dc:language><dc:date>1915-01-01</dc:date>"
        "<dc:publisher>Pub</dc:publisher><dc:description>Some  description</dc:description>"
        f"<dc:source>https://example.org/x</dc:source>{cover}"
    )


@pytest.mark.parametrize(
    ("meta_cover", "item"),
    [
        (
            '<meta name="cover" content="img"/>',
            '<item id="img" href="c.png" media-type="image/png"/>',
        ),
        (
            "",
            '<item id="img" href="c.png" media-type="image/png" properties="cover-image"/>',
        ),
    ],
)
def test_metadata_and_cover_are_extracted(
    tmp_path: Path, epub_kit: EpubKit, meta_cover: str, item: str
) -> None:
    path = epub_kit.make_epub(
        tmp_path / "book.epub",
        {"ch1.xhtml": epub_kit.page("<p>Body one. Body two.</p>")},
        metadata=metadata_xml(meta_cover),
        manifest_extra=item,
        extra_files={"c.png": b"PNGDATA"},
    )
    metadata = extract_text(path, "en").metadata
    assert metadata.title == "Tom & Jerry"
    assert metadata.author == "A. Author"
    assert metadata.language == "en"
    assert metadata.date == "1915-01-01"
    assert metadata.publisher == "Pub"
    assert metadata.description == "Some description"
    assert metadata.source == "https://example.org/x"
    assert metadata.cover == Cover("image/png", b"PNGDATA")


def test_missing_metadata_is_none(tmp_path: Path, epub_kit: EpubKit) -> None:
    path = epub_kit.make_epub(
        tmp_path / "book.epub",
        {"ch1.xhtml": epub_kit.page("<p>Body one. Body two.</p>")},
    )
    metadata = extract_text(path, "en").metadata
    assert metadata.title is None
    assert metadata.cover is None
