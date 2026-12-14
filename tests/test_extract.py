import re
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path

import pytest

from bibooks.domain import (
    AlignedPair,
    BookMeta,
    BookMetadata,
    Chapter,
    ChapterStart,
    ExtractedText,
)
from bibooks.ebook import render_epub, write_epub
from bibooks.extract import (
    apply_cleaning,
    extract_text,
    filter_sentences,
    paragraphs_from_text,
    sentences_from_paragraphs,
    trim_gutenberg,
)

MODIFIED = datetime(2025, 1, 1, tzinfo=UTC)
START = "*** START OF THE PROJECT GUTENBERG EBOOK TEST ***"
END = "*** END OF THE PROJECT GUTENBERG EBOOK TEST ***"


def extract_sentences(path: Path, language: str) -> list[str]:
    return list(extract_text(path, language).sentences)


def test_txt_paragraphs_are_split_into_sentences(tmp_path: Path) -> None:
    path = tmp_path / "book.txt"
    path.write_text("First one. Second one!\n\nThird   one?\n", encoding="utf-8")
    assert extract_sentences(path, "en") == ["First one.", "Second one!", "Third one?"]


def test_already_split_lines_are_preserved(tmp_path: Path) -> None:
    lines = [
        "CHAPTER I The Science of Deduction",
        "Sherlock Holmes took his bottle.",
        "I asked.",
    ]
    path = tmp_path / "split.txt"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    assert extract_sentences(path, "en") == lines


def test_unsupported_language_falls_back_to_regex_splitter() -> None:
    assert sentences_from_paragraphs(["Ena poved. Druga poved."], "xx") == [
        "Ena poved.",
        "Druga poved.",
    ]


def test_hard_wrapped_blocks_become_single_paragraphs() -> None:
    text = (
        "     CHAPTER I\n     The Science\n\n\n"
        "     Sherlock took his bottle from the\n     corner of the mantelpiece.\n\n"
        "     Three times a day.\n"
    )
    assert paragraphs_from_text(text) == [
        "CHAPTER I The Science",
        "Sherlock took his bottle from the corner of the mantelpiece.",
        "Three times a day.",
    ]


def test_long_lines_stay_separate_paragraphs_despite_blank_lines() -> None:
    long_line = "word " * 40
    text = f"{long_line}\n\n{long_line}\nshort tail\n"
    assert paragraphs_from_text(text) == [
        long_line.strip(),
        long_line.strip(),
        "short tail",
    ]


def test_raw_wrapped_text_chapter_heading_matches_regex(tmp_path: Path) -> None:
    path = tmp_path / "wrapped.txt"
    path.write_text(
        "          CHAPTER I\n          The Science of Deduction\n\n\n"
        "     First line of the\n     paragraph. Second sentence.\n",
        encoding="utf-8",
    )
    sentences = extract_sentences(path, "en")
    assert sentences == [
        "CHAPTER I The Science of Deduction",
        "First line of the paragraph.",
        "Second sentence.",
    ]
    assert re.match(r"CHAPTER .{1,4} .*", sentences[0])


def test_paragraphs_ignore_blank_lines() -> None:
    assert paragraphs_from_text("a  b\n\n\n c \n") == ["a b", "c"]


def test_epub_round_trip(tmp_path: Path) -> None:
    pairs = (
        AlignedPair(
            (0,), (0,), "Hello & welcome friend.", "Hallo und willkommen.", 1.0
        ),
        AlignedPair((1, 2), (1,), "Second part. Third part.", "Zweiter Teil.", 0.9),
    )
    files = render_epub(
        [Chapter("Chapter One", pairs)],
        BookMeta("Title", "Author", "en", "de"),
        "vertical",
        MODIFIED,
    )
    path = tmp_path / "book.epub"
    write_epub(path, files)
    sentences = extract_sentences(path, "en")
    assert sentences == [
        "Chapter One",
        "Hello & welcome friend.",
        "Hallo und willkommen.",
        "Second part.",
        "Third part.",
        "Zweiter Teil.",
    ]


def test_filter_sentences_skips_edges_and_drops_matching_lines() -> None:
    sentences = ["Title", "Page 1", "One.", "Page 2", "Two.", "Three.", "The End"]
    assert filter_sentences(sentences, 1, 1, r"^Page \d+$") == [
        "One.",
        "Two.",
        "Three.",
    ]


def test_filter_sentences_defaults_keep_everything() -> None:
    assert filter_sentences(["a", "b"]) == ["a", "b"]
    assert filter_sentences(["a", "b"], drop_regex="") == ["a", "b"]


def test_filter_sentences_skipping_more_than_available_is_empty() -> None:
    assert filter_sentences(["a", "b"], 1, 5) == []


def test_filter_sentences_rejects_negative_counts() -> None:
    with pytest.raises(ValueError, match="negative"):
        filter_sentences(["a"], -1, 0)


def test_trim_gutenberg_keeps_only_text_between_markers() -> None:
    blocks = ["junk", START.lower().replace("the", "this"), "body", END, "license"]
    assert trim_gutenberg(blocks) == ["body"]


def test_trim_gutenberg_without_markers_changes_nothing() -> None:
    assert trim_gutenberg(["a", "b"]) == ["a", "b"]


def test_txt_gutenberg_boilerplate_is_trimmed(tmp_path: Path) -> None:
    path = tmp_path / "book.txt"
    path.write_text(
        f"Header junk\n\n{START}\n\nBody one. Body two.\n\n{END}\n\nLicense text.\n",
        encoding="utf-8",
    )
    extracted = extract_text(path, "en")
    assert extracted.sentences == ("Body one.", "Body two.")
    assert extracted.chapter_starts == ()
    assert extracted.metadata.title is None


def test_gutenberg_flag_is_set_by_the_start_marker(tmp_path: Path) -> None:
    marked = tmp_path / "marked.txt"
    marked.write_text(f"Junk\n\n{START}\n\nBody one. Body two.\n", encoding="utf-8")
    plain = tmp_path / "plain.txt"
    plain.write_text("Body one. Body two.\n\nBody three.\n", encoding="utf-8")
    assert extract_text(marked, "en").gutenberg is True
    assert extract_text(marked, "en", auto_clean=False).gutenberg is True
    assert extract_text(plain, "en").gutenberg is False


def test_txt_without_auto_clean_keeps_gutenberg_text(tmp_path: Path) -> None:
    path = tmp_path / "book.txt"
    path.write_text(
        f"Header junk\n\n{START}\n\nBody one. Body two.\n\n{END}\n\nLicense text.\n",
        encoding="utf-8",
    )
    extracted = extract_text(path, "en", auto_clean=False)
    sentences = extracted.sentences
    assert sentences[0] == "Header junk"
    assert sentences[-1] == "License text."
    assert any("START OF THE PROJECT GUTENBERG" in s for s in sentences)
    assert any("END OF THE PROJECT GUTENBERG" in s for s in sentences)
    assert "Body one." in sentences


def test_txt_without_auto_clean_keeps_contents_block(tmp_path: Path) -> None:
    blocks = [
        "Title",
        "Contents.",
        "Chapter I",
        "Chapter II",
        "Chapter I",
        "Body of one. More body.",
        "Chapter II",
        "Body of two.",
    ]
    path = tmp_path / "book.txt"
    path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
    sentences = extract_text(path, "en", auto_clean=False).sentences
    assert sentences[:5] == (
        "Title",
        "Contents.",
        "Chapter I",
        "Chapter II",
        "Chapter I",
    )


def test_txt_contents_block_is_dropped_when_titles_repeat(tmp_path: Path) -> None:
    blocks = [
        "Title",
        "Contents.",
        "Chapter I",
        "Chapter II",
        "Chapter I",
        "Body of one. More body.",
        "Chapter II",
        "Body of two.",
    ]
    path = tmp_path / "book.txt"
    path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
    assert extract_sentences(path, "en") == [
        "Title",
        "Chapter I",
        "Body of one.",
        "More body.",
        "Chapter II",
        "Body of two.",
    ]


def test_txt_contents_lines_with_titles_end_at_repeated_chapter_number(
    tmp_path: Path,
) -> None:
    blocks = [
        "Le Tour du monde",
        "Table des matières",
        "I Dans lequel un voyage commence",
        "II Où l'on part",
        "III Où l'on arrive",
        "I",
        "Dans lequel un voyage commence",
        "Un long paragraphe. Avec deux phrases.",
    ]
    path = tmp_path / "book.txt"
    path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
    assert extract_sentences(path, "fr") == [
        "Le Tour du monde",
        "I",
        "Dans lequel un voyage commence",
        "Un long paragraphe.",
        "Avec deux phrases.",
    ]


def test_txt_contents_heading_without_repeated_titles_is_kept(tmp_path: Path) -> None:
    path = tmp_path / "book.txt"
    path.write_text("Contents\n\nOne\n\nTwo\n\nBody text here.\n", encoding="utf-8")
    assert extract_sentences(path, "en")[0] == "Contents"


def cleaning_input() -> ExtractedText:
    return ExtractedText(
        sentences=tuple(f"s{i}" for i in range(8)),
        chapter_starts=(
            ChapterStart(0, "Z"),
            ChapterStart(1, "A"),
            ChapterStart(3, "B"),
            ChapterStart(5, "C"),
            ChapterStart(7, "Y"),
        ),
        metadata=BookMetadata(title="T"),
    )


def test_apply_cleaning_remaps_chapter_starts() -> None:
    cleaned = apply_cleaning(cleaning_input(), 1, 1, "^s3$")
    assert cleaned.sentences == ("s1", "s2", "s4", "s5", "s6")
    assert cleaned.chapter_starts == (
        ChapterStart(0, "A"),
        ChapterStart(2, "B"),
        ChapterStart(3, "C"),
    )
    assert cleaned.metadata.title == "T"


def test_apply_cleaning_keeps_the_gutenberg_flag() -> None:
    flagged = replace(cleaning_input(), gutenberg=True)
    assert apply_cleaning(flagged, 1, 1, None).gutenberg is True


def test_apply_cleaning_keeps_later_start_when_starts_collapse() -> None:
    cleaned = apply_cleaning(cleaning_input(), 1, 1, "^s[34]$")
    assert cleaned.sentences == ("s1", "s2", "s5", "s6")
    assert cleaned.chapter_starts == (ChapterStart(0, "A"), ChapterStart(2, "C"))


def test_apply_cleaning_without_arguments_is_identity() -> None:
    extracted = cleaning_input()
    assert apply_cleaning(extracted) == extracted


def test_apply_cleaning_drops_start_without_following_sentence() -> None:
    cleaned = apply_cleaning(cleaning_input(), 0, 0, "^s[67]$")
    assert [c.title for c in cleaned.chapter_starts] == ["Z", "A", "B", "C"]


def test_pdf_is_rejected(tmp_path: Path) -> None:
    path = tmp_path / "book.PDF"
    path.write_bytes(b"%PDF-1.4")
    with pytest.raises(ValueError, match="PDF is not supported"):
        extract_sentences(path, "en")


def test_unknown_suffix_is_rejected(tmp_path: Path) -> None:
    path = tmp_path / "book.docx"
    path.write_bytes(b"")
    with pytest.raises(ValueError, match=r"\.docx"):
        extract_sentences(path, "en")


def test_invalid_epub_is_a_value_error(tmp_path: Path) -> None:
    path = tmp_path / "broken.epub"
    path.write_bytes(b"not a zip")
    with pytest.raises(ValueError, match="Not a valid EPUB"):
        extract_sentences(path, "en")
