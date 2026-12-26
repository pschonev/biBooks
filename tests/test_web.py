import io
import subprocess
import sys
import zipfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

import msgspec
import pytest

from bibooks import web
from bibooks.embeddings.precomputed import PrecomputedEmbeddings
from bibooks.project import (
    ChapterStartDTO,
    ProjectMetadata,
    ProjectSettings,
    ProjectSide,
)

SENTENCE_COUNT = 30
MAX_SIZE = 4
FORBIDDEN_MODULES = ("tqdm", "onnxruntime", "cappa", "ruaccent", "huggingface_hub")

type EmbedderFactory = Callable[[list[str], list[str]], PrecomputedEmbeddings]


@dataclass(frozen=True, slots=True)
class EpubKit:
    make_epub: Callable[..., Path]
    page: Callable[[str], str]
    ncx: Callable[[Sequence[tuple[str, str]]], str]
    nav: Callable[[Sequence[tuple[str, str]]], str]


def write_book(path: Path, prefix: str, count: int = SENTENCE_COUNT) -> list[str]:
    lines = [f"{prefix} sentence number c{i}." for i in range(count)]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return lines


def aligned_pairs(
    make_embedder: EmbedderFactory, source: list[str], target: list[str]
) -> list[web.PairDTO]:
    texts = web.overlaps(source, target, MAX_SIZE)
    matrix = make_embedder(source, target).embed(texts)
    return web.align(source, target, texts, matrix.tobytes(), matrix.shape[1], MAX_SIZE)


def test_browser_flow_extracts_cleans_aligns_and_builds_epub(
    tmp_path: Path, make_embedder: EmbedderFactory
) -> None:
    write_book(tmp_path / "src.txt", "source", SENTENCE_COUNT + 2)
    write_book(tmp_path / "tgt.txt", "target", SENTENCE_COUNT + 1)
    raw_source = web.extract_file(str(tmp_path / "src.txt"), "en")
    raw_target = web.extract_file(str(tmp_path / "tgt.txt"), "de")
    assert len(raw_source) == SENTENCE_COUNT + 2
    source = web.clean_sentences(raw_source, 0, 2, None)
    target = web.clean_sentences(raw_target, 0, 1, None)
    assert len(source) == len(target) == SENTENCE_COUNT

    pairs = aligned_pairs(make_embedder, source, target)
    assert [p.source_indices for p in pairs] == [[i] for i in range(SENTENCE_COUNT)]
    assert pairs[3].source_text == source[3]
    assert pairs[3].target_text == target[3]

    request = web.BookRequest(
        title="Test",
        author="Me",
        source_language="en",
        target_language="de",
        chapter_regex=r"source sentence number c1[05]\.",
    )
    epub = web.build_epub(pairs, source, request)
    with zipfile.ZipFile(io.BytesIO(epub)) as archive:
        first = archive.infolist()[0]
        assert first.filename == "mimetype"
        assert first.compress_type == zipfile.ZIP_STORED
        assert archive.read("mimetype") == b"application/epub+zip"
        chapters = [n for n in archive.namelist() if "chapter_" in n]
    assert len(chapters) == 3

    decoded = msgspec.json.decode(web.alignment_json_bytes(pairs))
    assert len(decoded) == SENTENCE_COUNT
    assert decoded[0]["source_text"] == source[0]


def preview_request(**changes: object) -> web.BookRequest:
    fields = {
        "title": "Test",
        "author": "Me",
        "source_language": "en",
        "target_language": "de",
        **changes,
    }
    return msgspec.convert(fields, web.BookRequest)


def test_book_request_accepts_the_legacy_vertical_layout() -> None:
    raw = msgspec.json.encode(
        {
            "title": "T",
            "author": "A",
            "source_language": "en",
            "target_language": "de",
            "layout": "vertical",
        }
    )
    assert web.load_book_request(raw).layout == "alternating"


def numbered_pairs(count: int, source: str = "Source") -> list[web.PairDTO]:
    return [
        web.PairDTO([i], [i], f"{source} {i}.", f"Target {i}.", 1.0)
        for i in range(count)
    ]


def test_preview_html_is_a_standalone_page_with_the_layout_css() -> None:
    pairs = numbered_pairs(3)
    html = web.preview_html(pairs, [p.source_text for p in pairs], preview_request())
    assert html.lstrip().startswith("<!DOCTYPE html>")
    assert "<h1>Test</h1>" in html
    assert "Source 0." in html
    assert "Target 0." in html
    assert "<style>" in html
    assert "display: table" not in html
    side_by_side = web.preview_html(
        pairs,
        [p.source_text for p in pairs],
        preview_request(layout="side-by-side"),
    )
    assert "display: table" in side_by_side
    assert "<link" not in side_by_side


def test_footnote_layout_preview_and_epub_keep_links_local_to_chapters() -> None:
    pairs = numbered_pairs(4)
    sources = [p.source_text for p in pairs]
    request = preview_request(
        layout="footnotes",
        join_short_pairs=True,
        chapter_starts=[{"sentence_index": 2, "title": "Second"}],
    )
    preview = web.preview_html(pairs, sources, request)
    assert preview.count('class="translation"') == 2
    assert preview.count(">T1</a></sup>") == 2
    assert ".notes aside:target" in preview
    assert 'class="tgt"' not in preview
    with zipfile.ZipFile(
        io.BytesIO(web.build_epub(pairs, sources, request))
    ) as archive:
        for number, text in enumerate(
            ("Target 0. Target 1.", "Target 2. Target 3."), 1
        ):
            page = archive.read(f"OEBPS/chapter_{number:03d}.xhtml").decode()
            assert text in page
            assert text in preview
            assert ".notes aside:target" not in page
            assert page.count('class="translation"') == 1
            for key in ("passage", "translation"):
                fragment = f"{key}-c{number}-1"
                for document in (page, preview):
                    assert document.count(f'id="{fragment}"') == 1
                    assert document.count(f'href="#{fragment}"') == 1


@pytest.mark.parametrize(
    ("options", "expected"),
    [
        ({"marker": "diamond"}, ">◇</a>"),
        ({"marker": "numbered"}, ">T1</a></sup>"),
        ({"marker": "asterisk"}, ">*</a></sup>"),
        ({"marker": "invisible"}, 'class="passage-link"'),
        ({"marker": "custom", "custom": "<&>"}, ">&lt;&amp;&gt;</a></sup>"),
        ({"marker": "custom", "custom": "  "}, ">T1</a></sup>"),
    ],
)
def test_translation_controls_match_preview_and_download(
    options: dict[str, object],
    expected: str,
) -> None:
    pairs = numbered_pairs(1)
    sources = [pairs[0].source_text]
    request = preview_request(layout="footnotes", translation=options)
    assert expected in web.preview_html(pairs, sources, request)
    epub = web.build_epub(pairs, sources, request)
    with zipfile.ZipFile(io.BytesIO(epub)) as archive:
        assert expected in archive.read("OEBPS/chapter_001.xhtml").decode()


@pytest.mark.parametrize("custom", ["abcde", "a\x00b"])
def test_invalid_custom_markers_are_rejected(custom: str) -> None:
    with pytest.raises(ValueError, match="printable characters"):
        preview_request(
            layout="footnotes", translation={"marker": "custom", "custom": custom}
        )


def test_preview_html_shows_at_most_max_pairs_across_chapters() -> None:
    pairs = numbered_pairs(50)
    sources = [p.source_text for p in pairs]
    assert (
        web.preview_html(pairs, sources, preview_request()).count('class="pair"') == 40
    )
    limited = web.preview_html(pairs, sources, preview_request(), max_pairs=5)
    assert limited.count('class="pair"') == 5
    chaptered = preview_request(
        chapter_starts=[{"sentence_index": 10, "title": "Second"}]
    )
    spanning = web.preview_html(pairs, sources, chaptered, max_pairs=20)
    assert spanning.count('class="pair"') == 20
    assert "<h1>Test</h1>" in spanning
    assert "<h1>Second</h1>" in spanning
    assert "Source 19." in spanning
    assert "Source 20." not in spanning
    within_first = web.preview_html(pairs, sources, chaptered, max_pairs=5)
    assert within_first.count('class="pair"') == 5
    assert "<h1>Second</h1>" not in within_first


def test_preview_html_shows_the_translated_title_from_target_chapters() -> None:
    pairs = numbered_pairs(20)
    request = preview_request(
        chapter_starts=[{"sentence_index": 0, "title": "First"}],
        target_chapter_starts=[{"sentence_index": 0, "title": "Erstes"}],
    )
    html = web.preview_html(pairs, [p.source_text for p in pairs], request)
    assert "<h1>First</h1>" in html
    assert 'lang="de">Erstes</p>' in html


def test_align_matches_chapter_by_chapter_with_starts(
    make_embedder: EmbedderFactory,
) -> None:
    source = [f"source sentence number c{i}." for i in range(SENTENCE_COUNT)]
    target = [f"target sentence number c{i}." for i in range(SENTENCE_COUNT)]
    texts = web.overlaps(source, target, MAX_SIZE)
    matrix = make_embedder(source, target).embed(texts)
    pairs = web.align(
        source,
        target,
        texts,
        matrix.tobytes(),
        matrix.shape[1],
        MAX_SIZE,
        [0, 15],
        [0, 15],
    )
    assert [p.source_indices for p in pairs] == [[i] for i in range(SENTENCE_COUNT)]
    assert [p.target_indices for p in pairs] == [[i] for i in range(SENTENCE_COUNT)]


def test_preview_html_uses_stress_display_and_honours_join_short() -> None:
    pairs = [
        web.PairDTO(
            [0], [0], "Long source sentence here.", "Lange Zeile.", 1.0, "Lóng"
        ),
        web.PairDTO([1], [1], "- Yes.", "- Ja.", 1.0, "- Yés."),
    ]
    sources = [p.source_text for p in pairs]
    plain = web.preview_html(pairs, sources, preview_request())
    assert plain.count('class="pair"') == 2
    assert "Lóng" in plain
    joined = web.preview_html(pairs, sources, preview_request(join_short_pairs=True))
    assert joined.count('class="pair"') == 1
    assert "Lóng - Yés." in joined
    assert "Lange Zeile. - Ja." in joined


def test_preview_html_escapes_text() -> None:
    pairs = [web.PairDTO([0], [0], "<b>&", "x", 1.0)]
    html = web.preview_html(pairs, ["<b>&"], preview_request())
    assert "&lt;b&gt;&amp;" in html


def test_preview_html_needs_pairs() -> None:
    with pytest.raises(ValueError, match="without chapters"):
        web.preview_html([], [], preview_request())


def test_summary_reports_unmatched_pairs() -> None:
    pairs = [
        web.PairDTO([0], [0], "a", "b", 0.8),
        web.PairDTO([1], [], "c", "", 0.0),
    ]
    report = web.summary(pairs)
    assert report.pair_count == 2
    assert report.unmatched_count == 1
    assert report.median_score == pytest.approx(0.8)
    assert report.longest_unmatched_run == (1, 1)
    assert len(report.warnings) == 1


def test_extract_book_returns_sentences_and_metadata(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    path = epub_kit.make_epub(
        tmp_path / "book.epub",
        {"body.xhtml": epub_kit.page("<p>Body one. Body two.</p>")},
        metadata="<dc:title>Tiny</dc:title>",
    )
    extracted = web.extract_book(str(path), "en")
    assert extracted.sentences == ["Body one.", "Body two."]
    assert extracted.metadata.title == "Tiny"
    assert extracted.metadata.cover_base64 is None
    assert extracted.metadata.gutenberg is False
    assert extracted.removed_sentences == 0


def test_extract_book_reports_heading_lines_of_automatic_chapters(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    path = epub_kit.make_epub(
        tmp_path / "book.epub",
        {
            "body.xhtml": epub_kit.page(
                """
                <h2>One</h2><p>Body one. Body two.</p>
                <h2>Two</h2><p>Body three. Body four.</p>
                """
            )
        },
    )
    extracted = web.extract_book(str(path), "en")
    assert extracted.sentences == [
        "Body one.",
        "Body two.",
        "Body three.",
        "Body four.",
    ]
    assert [(c.sentence_index, c.title, c.lines) for c in extracted.chapter_starts] == [
        (0, "One", ["One"]),
        (2, "Two", ["Two"]),
    ]


def test_extract_book_flags_gutenberg_epubs(tmp_path: Path, epub_kit: EpubKit) -> None:
    path = epub_kit.make_epub(
        tmp_path / "book.epub",
        {
            "head.xhtml": epub_kit.page(
                "<p>*** START OF THE PROJECT GUTENBERG EBOOK TEST ***</p>"
            ),
            "body.xhtml": epub_kit.page("<p>Body one. Body two.</p>"),
        },
        metadata="<dc:title>Tiny</dc:title><dc:date>2005-08-17</dc:date>",
    )
    extracted = web.extract_book(str(path), "en")
    assert extracted.metadata.gutenberg is True
    assert extracted.metadata.date == "2005-08-17"


def test_extract_book_reports_removed_boilerplate_and_can_keep_it(
    tmp_path: Path,
) -> None:
    path = tmp_path / "book.txt"
    path.write_text(
        "Header junk\n\n*** START OF THE PROJECT GUTENBERG EBOOK T ***\n\n"
        "Body one. Body two.\n\n*** END OF THE PROJECT GUTENBERG EBOOK T ***\n\nLicense.\n",
        encoding="utf-8",
    )
    cleaned = web.extract_book(str(path), "en")
    assert cleaned.sentences == ["Body one.", "Body two."]
    assert cleaned.metadata.gutenberg is True
    raw = web.extract_book(str(path), "en", auto_clean=False)
    assert raw.metadata.gutenberg is True
    assert raw.removed_sentences == 0
    assert cleaned.removed_sentences == len(raw.sentences) - len(cleaned.sentences)
    assert cleaned.removed_sentences >= 4


def test_project_round_trips_through_web_wrappers(
    tmp_path: Path, make_embedder: EmbedderFactory
) -> None:
    source = write_book(tmp_path / "src.txt", "source")
    target = write_book(tmp_path / "tgt.txt", "target")
    pairs = aligned_pairs(make_embedder, source, target)
    project = web.project_from_state(
        ProjectMetadata(
            title="Test", source_language="en", target_language="de", author="Me"
        ),
        ProjectSide(
            language="en",
            sentences=source,
            chapter_starts=[ChapterStartDTO(sentence_index=10, title="Ten")],
        ),
        ProjectSide(language="de", sentences=target),
        pairs,
        ProjectSettings(),
    )
    reloaded = web.load_project_json(web.dump_project_json(project))
    assert reloaded == project
    assert [p.source_text for p in web.project_pairs(reloaded)] == source
    with zipfile.ZipFile(io.BytesIO(web.build_project_epub(reloaded))) as archive:
        names = archive.namelist()
    assert "OEBPS/chapter_001.xhtml" in names
    assert "OEBPS/chapter_002.xhtml" in names


def test_alignment_dto_round_trips_through_json(
    tmp_path: Path, make_embedder: EmbedderFactory
) -> None:
    source = write_book(tmp_path / "src.txt", "source")
    target = write_book(tmp_path / "tgt.txt", "target")
    pairs = aligned_pairs(make_embedder, source, target)
    decoded = msgspec.json.decode(msgspec.json.encode(pairs), type=list[web.PairDTO])
    assert decoded == pairs


def test_align_rejects_embeddings_of_wrong_size() -> None:
    with pytest.raises(ValueError, match="embeddings hold"):
        web.align(["a"], ["b"], ["a", "b"], bytes(4 * 5), 4, MAX_SIZE)


def test_overlaps_reject_empty_text() -> None:
    with pytest.raises(ValueError, match="at least one sentence"):
        web.overlaps(["a"], [], MAX_SIZE)


def test_pdf_is_rejected(tmp_path: Path) -> None:
    path = tmp_path / "book.pdf"
    path.write_bytes(b"%PDF-1.4")
    with pytest.raises(ValueError, match="PDF is not supported"):
        web.extract_file(str(path), "en")


def test_importing_web_loads_no_cli_only_dependencies() -> None:
    code = (
        "import sys, bibooks.web; "
        f"print([m for m in {FORBIDDEN_MODULES!r} if m in sys.modules])"
    )
    result = subprocess.run(  # noqa: S603
        [sys.executable, "-c", code],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout.strip() == "[]"
