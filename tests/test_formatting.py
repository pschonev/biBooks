"""Formatting and footnotes from an EPUB to the finished book."""

from collections.abc import Callable, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol
from xml.etree import ElementTree as ET

import msgspec
import pytest
from bs4 import BeautifulSoup

from bibooks.domain import (
    AlignedPair,
    BookMeta,
    Chapter,
    Mark,
    RichText,
    TranslationOptions,
)
from bibooks.ebook import BookNotes, merge_pairs, render_epub, render_preview
from bibooks.extract import apply_cleaning, extract_text
from bibooks.extract.inline import parse_css
from bibooks.marks import display_marks, split_marks
from bibooks.markup import inline_html
from bibooks.project import ProjectFile, load_project
from bibooks.web import extract_book


class EpubKit(Protocol):
    make_epub: Callable[..., Path]
    page: Callable[[str], str]


MODIFIED = datetime(2026, 1, 1, tzinfo=UTC)
META = BookMeta("T", "A", "en", "de")


def styled(sentences: Sequence[str], marks: Sequence[tuple[Mark, ...]]) -> list[str]:
    """Every formatted piece as "kind:text"."""
    return [
        f"{m.kind}:{s[m.start : m.end]}"
        for s, found in zip(sentences, marks, strict=True)
        for m in found
        if m.start < m.end
    ]


def test_tags_styles_and_classes_are_read(tmp_path: Path, epub_kit: EpubKit) -> None:
    body = """
    <p>An <i>old</i> and <strong>bold</strong> <span class="it">classy</span> one.
    Then <span style="font-variant: small-caps">Small</span> x<sup>2</sup>.</p>
    <p class="it">All <span class="plain">but</span> this.</p>
    """
    page = epub_kit.page(body).replace(
        "<head>", '<head><link rel="stylesheet" href="css/s.css"/>'
    )
    path = epub_kit.make_epub(
        tmp_path / "b.epub",
        {"a.xhtml": page},
        extra_files={
            "css/s.css": b"/* x */ .it { font-style: italic } .plain{font-style:normal}"
        },
    )
    found = extract_text(path, "en", auto_clean=False)
    assert found.sentences == (
        "An old and bold classy one.",
        "Then Small x2.",
        "All but this.",
    )
    assert styled(found.sentences, found.marks) == [
        "i:old",
        "b:bold",
        "i:classy",
        "sc:Small",
        "sup:2",
        "i:All",
        "i:this.",
    ]
    assert [any(m.kind == "p" for m in ms) for ms in found.marks] == [True, False, True]


def test_css_ignores_selectors_it_cannot_judge() -> None:
    rules = parse_css("p .x {font-style: italic} em.y, b {font-weight: 700}")
    assert rules == {("em", "y"): {"b": True}, ("b", ""): {"b": True}}


NOTE_STYLES = {
    "gutenberg": (
        '<p>A word<a id="r1" href="#f1">[1]</a> here. Next one.</p>',
        '<p><a id="f1" href="#r1">[1]</a> The <i>note</i>.</p>',
    ),
    "epub3": (
        '<p>A word<a epub:type="noteref" href="notes.xhtml#f1">note</a> here. Next one.</p>',
        '<aside id="f1" epub:type="footnote"><p>The <i>note</i>.</p></aside>',
    ),
    "superscript in a list": (
        '<p>A word<sup><a id="r1" href="notes.xhtml#f1">1</a></sup> here. Next one.</p>',
        '<ol><li id="f1"><p>The <i>note</i>. <a href="a.xhtml#r1">↩</a></p></li></ol>',
    ),
    "empty anchor": (
        '<p>A word<a id="r1" href="#f1">1</a> here. Next one.</p>',
        '<p><a id="f1"></a></p><p class="foot">1 (<a href="#r1">return</a>)<br/> The <i>note</i>.</p>',
    ),
}


@pytest.mark.parametrize("style", NOTE_STYLES)
def test_linked_notes_move_out_of_the_text(
    tmp_path: Path, epub_kit: EpubKit, style: str
) -> None:
    text, note = NOTE_STYLES[style]
    if "notes.xhtml" in text:
        documents = {
            "a.xhtml": epub_kit.page(text),
            "notes.xhtml": epub_kit.page(f"<h2>Notes</h2>{note}"),
        }
    else:
        documents = {"a.xhtml": epub_kit.page(f"{text}<h2>Footnotes</h2>{note}")}
    path = epub_kit.make_epub(tmp_path / "b.epub", documents, nonlinear={"notes"})
    found = extract_text(path, "en", auto_clean=False)
    assert found.sentences == ("A word here.", "Next one.")
    marks = [m for m in found.marks[0] if m.kind == "note"]
    assert [(m.start, m.end) for m in marks] == [(6, 6)]
    assert found.notes == {marks[0].note: (RichText("The note.", (Mark("i", 4, 8),)),)}


def test_links_that_are_not_notes_stay_text(tmp_path: Path, epub_kit: EpubKit) -> None:
    body = """
    <p><a href="#c1">1</a></p>
    <p>See chapter <a href="#c1">1</a> or page <a href="#page_5">5</a>.</p>
    <h2 id="c1">One</h2>
    <p><span id="page_5" class="pagenum"></span>5 men came.</p>
    """
    path = epub_kit.make_epub(tmp_path / "b.epub", {"a.xhtml": epub_kit.page(body)})
    found = extract_text(path, "en", auto_clean=False)
    assert "See chapter 1 or page 5." in found.sentences
    assert found.notes == {}


def test_cleaning_keeps_marks_with_their_sentences(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    body = "<p>One. Two <i>it</i>.</p><p>Three <b>bo</b>.</p>"
    path = epub_kit.make_epub(tmp_path / "b.epub", {"a.xhtml": epub_kit.page(body)})
    cleaned = apply_cleaning(extract_text(path, "en", auto_clean=False), 1, 0, None)
    assert styled(cleaned.sentences, cleaned.marks) == ["i:it", "b:bo"]


def test_marks_follow_a_text_into_its_sentences() -> None:
    marks = (Mark("i", 2, 9), Mark("note", 5, 5, "n1"), Mark("br", 6, 6))
    assert split_marks("Ab cd. Ef gh.", marks, ["Ab cd.", "Ef gh."]) == [
        (Mark("i", 3, 6), Mark("note", 5, 5, "n1")),
        (Mark("i", 0, 2),),
    ]


def test_marks_move_onto_stress_marked_text() -> None:
    assert display_marks("слово да", "сло\u0301во да", (Mark("i", 0, 5),)) == (
        Mark("i", 0, 6),
    )


def test_overlapping_marks_give_nested_tags() -> None:
    html = inline_html("a<bcd", (Mark("i", 0, 3), Mark("b", 2, 5)), lambda _: "")
    assert html == "<em>a&lt;<strong>b</strong></em><strong>cd</strong>"


def chapters() -> list[Chapter]:
    first = AlignedPair(
        (0,),
        (0,),
        "One word.",
        "Ein Wort.",
        0.1,
        source_marks=(Mark("i", 4, 8), Mark("note", 8, 8, "n1")),
        target_marks=(Mark("note", 9, 9, "n1"),),
    )
    second = AlignedPair(
        (1,), (), "Two.", "", 0.0, source_marks=(Mark("note", 4, 4, "n1"),)
    )
    return [Chapter("C", (first, second), title_notes=("n2",))]


NOTES = BookNotes(
    {"n1": (RichText("Source <note>.", (Mark("b", 0, 6),)),), "n2": (RichText("T."),)},
    {"n1": (RichText("Fußnote."),), "unused": (RichText("Never."),)},
)


def test_notes_are_numbered_and_linked_both_ways() -> None:
    files = render_epub(chapters(), META, "alternating", MODIFIED, notes=NOTES)
    html = files["OEBPS/chapter_001.xhtml"].decode()
    soup = BeautifulSoup(html, "html.parser")
    references = soup.find_all("a", attrs={"epub:type": "noteref"})
    assert [a.get_text() for a in references] == ["1", "2", "3", "2"]
    asides = soup.find_all("aside")
    assert [a["lang"] for a in asides] == ["en", "en", "de"]
    ids = [t["id"] for t in soup.find_all(id=True)]
    assert len(ids) == len(set(ids))
    for link in soup.find_all("a"):
        assert str(link["href"]).removeprefix("#") in ids
    assert "<strong>Source</strong> &lt;note&gt;." in html
    assert "One <em>word</em>" in html
    assert "Never." not in html


def test_unknown_notes_and_plain_books_leave_no_trace() -> None:
    html = render_preview(chapters(), "en", "de", "alternating")
    assert "noteref" not in html.split("</style>")[1]
    assert "<section" not in html


def test_translation_notes_preserve_formatting_and_both_books_notes() -> None:
    first, second = chapters()[0].pairs
    extra = AlignedPair(
        (), (1,), "", "Nur hier & da.", 0, target_marks=(Mark("b", 4, 8),)
    )
    chapter = Chapter("One", (first, second, extra), "Eins", ("n2",), ("n1",))
    files = render_epub(
        [chapter],
        META,
        "footnotes",
        MODIFIED,
        notes=NOTES,
        translation=TranslationOptions(marker="numbered"),
    )
    html = files["OEBPS/chapter_001.xhtml"].decode()
    soup = BeautifulSoup(html, "html.parser")
    assert not soup.select(".tgt, .tgt-title")
    assert [p.get_text() for p in soup.select(".src")] == [
        "One word3.T2",
        "Two.3",
        "T3",
    ]
    assert [a.get_text() for a in soup.select(".translation-ref a")] == [
        "T1",
        "T2",
        "T3",
    ]
    notes = soup.select("aside.translation")
    assert [n.get_text().strip() for n in notes] == [
        "T1. Eins2",
        "T2. Ein Wort.2",
        "T3. Nur hier & da.",
    ]
    assert all(n["lang"] == "de" and n["epub:type"] == "footnote" for n in notes)
    assert "Nur <strong>hier</strong> &amp; da." in html
    assert "<strong>Source</strong> &lt;note&gt;." in html
    assert html.count("Fußnote.") == 1
    assert "Never." not in html
    assert b"display: none" not in files["OEBPS/style.css"]
    ids = [t["id"] for t in soup.find_all(id=True)]
    assert len(ids) == len(set(ids))
    for link in soup.find_all("a"):
        assert str(link["href"]).removeprefix("#") in ids
    for link, note in zip(soup.select(".translation-ref a"), notes, strict=True):
        assert link["href"] == f"#{note['id']}"
        assert note.select("a")[0]["href"] == f"#{link['id']}"


def test_passage_links_split_around_notes_without_losing_formatting() -> None:
    linked = AlignedPair(
        (0,),
        (0,),
        "Sea & sky",
        "Meer und Himmel",
        1.0,
        source_marks=(Mark("i", 0, 9), Mark("note", 3, 3, "n1"), Mark("b", 6, 9)),
    )
    only_source = AlignedPair((1,), (), "Alone.", "", 0.0)
    only_target = AlignedPair((), (1,), "", "Allein.", 0.0)
    chapter = Chapter("One", (linked, only_source, only_target), "Eins", ("n2",))
    files = render_epub(
        [chapter],
        META,
        "footnotes",
        MODIFIED,
        notes=NOTES,
        translation=TranslationOptions(marker="invisible"),
    )
    html = files["OEBPS/chapter_001.xhtml"].decode()
    ET.fromstring(html)  # noqa: S314
    soup = BeautifulSoup(html, "html.parser")
    assert not soup.select("a a")
    assert [a.get_text() for a in soup.select("h1 a")] == ["One", "1"]
    first, second, third = soup.select(".src")
    links = first.select("a.passage-link")
    assert [a["href"] for a in links] == ["#translation-c1-2"] * 2
    assert [a.get_text() for a in first.select("a")] == ["Sea", "2", " & sky"]
    assert [a.get_text() for a in first.select("em")] == ["Sea", " & sky"]
    assert "<strong>sky</strong>" in html
    assert not second.select("a")
    assert third.get_text() == "T3"
    ids = [a["id"] for a in soup.select("[id]")]
    assert len(set(ids)) == len(ids)
    for a in soup.select("a"):
        assert str(a["href"]).removeprefix("#") in ids


def test_translation_options_do_not_affect_other_layouts() -> None:
    for layout in ("alternating", "side-by-side"):
        html = render_preview(
            chapters(),
            "en",
            "de",
            layout,
            NOTES,
            translation=TranslationOptions(marker="invisible"),
        )
        body = BeautifulSoup(html, "html.parser")
        assert not body.select(".passage-link, .translation-ref")
        assert body.select(".tgt")[0].get_text().startswith("Ein Wort.")


def test_merged_pairs_shift_the_second_marks() -> None:
    first, second = chapters()[0].pairs
    merged = merge_pairs(first, second)
    assert merged.source_marks[-1] == Mark("note", 14, 14, "n1")


def test_projects_keep_formatting_and_reject_misplaced_marks(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    text, note = NOTE_STYLES["gutenberg"]
    path = epub_kit.make_epub(
        tmp_path / "b.epub", {"a.xhtml": epub_kit.page(text + note)}
    )
    book = extract_book(str(path), "en", auto_clean=False)
    raw = msgspec.json.decode(msgspec.json.encode(book))
    side = {
        "language": "en",
        "sentences": raw["sentences"],
        "marks": raw["marks"],
        "notes": raw["notes"],
    }
    data = {
        "version": 1,
        "metadata": {"title": "T", "source_language": "en", "target_language": "de"},
        "source": side,
        "target": {"language": "de", "sentences": ["Eins."]},
        "alignment": [{"source": [0, 1], "target": [0]}],
    }
    project = load_project(msgspec.json.encode(data))
    assert isinstance(project, ProjectFile)
    assert project.source.marks == book.marks
    assert project.source.notes == book.notes
    side["marks"] = [[["i", 0, 99, None]], []]
    with pytest.raises(ValueError, match="outside the text"):
        load_project(msgspec.json.encode(data))
    side["marks"] = [[]]
    with pytest.raises(ValueError, match="1 of 2 sentences"):
        load_project(msgspec.json.encode(data))
