import re
import zipfile
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from pathlib import Path

import pytest
from cappa.testing import CommandRunner

from bibooks.cli import Bibooks, Build, Create
from bibooks.config import BookConfig
from bibooks.extract import extract_text
from bibooks.pipeline import resolve_meta

REPO_ROOT = Path(__file__).resolve().parent.parent
SAMPLE_LINES = 20
START = "*** START OF THE PROJECT GUTENBERG EBOOK TEST ***"
END = "*** END OF THE PROJECT GUTENBERG EBOOK TEST ***"
CHAPTER_TEXTS = {
    "en": [
        "The old cat sleeps on the warm sofa. Outside the rain falls on the quiet street.",
        "Maria buys fresh bread at the bakery. Then she walks to the train station.",
        "The train leaves at noon. Nobody on the platform says a word.",
    ],
    "de": [
        "Die alte Katze schläft auf dem warmen Sofa. Draußen fällt der Regen auf die ruhige Straße.",
        "Maria kauft frisches Brot in der Bäckerei. Dann geht sie zum Bahnhof.",
        "Der Zug fährt am Mittag ab. Niemand auf dem Bahnsteig sagt ein Wort.",
    ],
}


@dataclass(frozen=True, slots=True)
class EpubKit:
    make_epub: Callable[..., Path]
    page: Callable[[str], str]
    ncx: Callable[[Sequence[tuple[str, str]]], str]
    nav: Callable[[Sequence[tuple[str, str]]], str]


@pytest.fixture
def runner() -> CommandRunner[Bibooks]:
    return CommandRunner(Bibooks, color=False)


def test_help_lists_all_commands(
    runner: CommandRunner[Bibooks], capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(SystemExit) as exit_info:
        runner.parse("--help")
    assert exit_info.value.code == 0
    out = capsys.readouterr().out
    for command in ("create", "build", "extract", "build-project"):
        assert command in out


@pytest.mark.parametrize("layout", ["side-by-side", "footnotes"])
def test_create_arguments_become_config(
    runner: CommandRunner[Bibooks], layout: str
) -> None:
    parsed = runner.parse(
        "create",
        "a.txt",
        "b.txt",
        "-o",
        "out.epub",
        "--layout",
        layout,
        "--src-lang",
        "ru",
        "--stress",
        "--join-short-pairs",
    )
    assert isinstance(parsed.command, Create)
    config = parsed.command.to_config()
    assert config.output.join_short_pairs
    assert config.book.title is None
    assert config.source.path == Path("a.txt")
    assert config.source.language == "ru"
    assert config.source.stress
    assert config.target.language == "de"
    assert config.output.layout == layout
    assert config.output.path == Path("out.epub")
    assert config.alignment.embedding_backend == "onnx"


def test_translation_controls_become_config(runner: CommandRunner[Bibooks]) -> None:
    parsed = runner.parse(
        "create",
        "a.txt",
        "b.txt",
        "-o",
        "o.epub",
        "--layout",
        "footnotes",
        "--translation-marker",
        "custom",
        "--custom-marker",
        "§",
    )
    assert isinstance(parsed.command, Create)
    options = parsed.command.to_config().output.translation
    assert options.marker == "custom"
    assert options.custom == "§"


def test_cleaning_metadata_and_cover_flags_become_config(
    runner: CommandRunner[Bibooks],
) -> None:
    parsed = runner.parse(
        "create",
        "a.epub",
        "b.epub",
        "-o",
        "out.epub",
        "--src-skip-start",
        "3",
        "--src-skip-end",
        "2",
        "--src-drop-regex",
        "^Page",
        "--tgt-skip-start",
        "4",
        "--tgt-drop-regex",
        "^Seite",
        "--year",
        "1915",
        "--publisher",
        "Pub",
        "--description",
        "About",
        "--cover",
        "c.png",
    )
    assert isinstance(parsed.command, Create)
    config = parsed.command.to_config()
    assert config.book.title is None
    assert (config.source.skip_start, config.source.skip_end) == (3, 2)
    assert config.source.drop_regex == "^Page"
    assert (config.target.skip_start, config.target.skip_end) == (4, 0)
    assert config.target.drop_regex == "^Seite"
    assert config.book.year == "1915"
    assert config.book.publisher == "Pub"
    assert config.book.description == "About"
    assert config.book.cover == Path("c.png")


def test_extract_writes_cleaned_sentences(
    runner: CommandRunner[Bibooks], tmp_path: Path
) -> None:
    book = tmp_path / "book.txt"
    book.write_text("Title\nOne.\nPage 2\nTwo.\nThe End\n", encoding="utf-8")
    output = tmp_path / "out" / "clean.txt"
    runner.invoke(
        "extract",
        str(book),
        "-o",
        str(output),
        "--lang",
        "en",
        "--skip-start",
        "1",
        "--skip-end",
        "1",
        "--drop-regex",
        r"^Page \d+$",
    )
    assert output.read_text(encoding="utf-8") == "One.\nTwo.\n"


def test_extract_unsupported_file_exits_with_error(
    runner: CommandRunner[Bibooks], tmp_path: Path
) -> None:
    book = tmp_path / "book.pdf"
    book.write_bytes(b"%PDF")
    with pytest.raises(SystemExit) as exit_info:
        runner.invoke("extract", str(book), "-o", str(tmp_path / "o.txt"))
    assert exit_info.value.code == 1


def test_extract_reads_epub_structure(
    runner: CommandRunner[Bibooks], tmp_path: Path, epub_kit: EpubKit
) -> None:
    page = epub_kit.page
    book = epub_kit.make_epub(
        tmp_path / "book.epub",
        {
            "pg.xhtml": page(f"<p>Junk.</p><p>{START}</p>"),
            "body.xhtml": page("<p>Body one. Body two.</p>"),
            "end.xhtml": page(f"<p>{END}</p><p>License.</p>"),
        },
    )
    output = tmp_path / "clean.txt"
    runner.invoke("extract", str(book), "-o", str(output))
    assert output.read_text(encoding="utf-8") == "Body one.\nBody two.\n"


def test_year_is_not_taken_from_source_epub_date(
    tmp_path: Path, epub_kit: EpubKit
) -> None:
    book = epub_kit.make_epub(
        tmp_path / "book.epub",
        {"body.xhtml": epub_kit.page("<p>Body one. Body two.</p>")},
        metadata="<dc:title>Tiny</dc:title><dc:date>2005-01-01</dc:date>",
    )
    extracted = extract_text(book, "en")
    assert extracted.metadata.date == "2005-01-01"
    languages = ("en", "de")
    assert resolve_meta(BookConfig(), book, extracted, languages).year is None
    explicit = BookConfig(year="1915")
    assert resolve_meta(explicit, book, extracted, languages).year == "1915"
    assert resolve_meta(explicit, book, extracted, languages).title == "Tiny"


def test_build_takes_config_path(runner: CommandRunner[Bibooks]) -> None:
    parsed = runner.parse("build", "conf.toml")
    assert parsed.command == Build("conf.toml")


def test_invalid_layout_is_rejected(runner: CommandRunner[Bibooks]) -> None:
    with pytest.raises(SystemExit) as exit_info:
        runner.parse("create", "a.txt", "b.txt", "-o", "o.epub", "--layout", "diagonal")
    assert exit_info.value.code != 0


def test_build_with_missing_config_exits_with_error(
    runner: CommandRunner[Bibooks], tmp_path: Path
) -> None:
    with pytest.raises(SystemExit) as exit_info:
        runner.invoke("build", str(tmp_path / "missing.toml"))
    assert exit_info.value.code == 1


def chaptered_epub(kit: EpubKit, path: Path, language: str) -> Path:
    titles = [("one", "Chapter"), ("two", "Chapter"), ("three", "Chapter")]
    documents = {
        "pg.xhtml": kit.page(f"<p>Header junk.</p><p>{START}</p>"),
        **{
            f"{name}.xhtml": kit.page(
                f'<h2 id="{name}">{label} {name}</h2><p>{text}</p>'
            )
            for (name, label), text in zip(titles, CHAPTER_TEXTS[language], strict=True)
        },
        "end.xhtml": kit.page(f"<p>{END}</p><p>License text.</p>"),
    }
    toc = kit.ncx(
        [(f"{label} {name}", f"{name}.xhtml#{name}") for name, label in titles]
    )
    metadata = (
        f"<dc:title>Tiny {language}</dc:title><dc:creator>Some Author</dc:creator>"
    )
    return kit.make_epub(path, documents, toc_ncx=toc, metadata=metadata)


@pytest.mark.slow
def test_create_from_epubs_trims_splits_chapters_and_fills_metadata(
    runner: CommandRunner[Bibooks], tmp_path: Path, epub_kit: EpubKit
) -> None:
    source = chaptered_epub(epub_kit, tmp_path / "en.epub", "en")
    target = chaptered_epub(epub_kit, tmp_path / "de.epub", "de")
    output = tmp_path / "tiny.epub"
    runner.invoke(
        "create",
        str(source),
        str(target),
        "-o",
        str(output),
        "--src-lang",
        "en",
        "--tgt-lang",
        "de",
    )
    with zipfile.ZipFile(output) as archive:
        chapters = sorted(n for n in archive.namelist() if "chapter_" in n)
        text = "".join(archive.read(n).decode() for n in chapters)
        opf = archive.read("OEBPS/content.opf").decode()
    assert len(chapters) == len(CHAPTER_TEXTS["en"])
    assert "<h1>Chapter one</h1>" in text
    assert re.search(r'class="(?:src|tgt)"[^>]*>Chapter', text) is None
    assert "Header junk" not in text
    assert "License text" not in text
    assert "<dc:title>Tiny en</dc:title>" in opf
    assert "<dc:creator>Some Author</dc:creator>" in opf


@pytest.mark.slow
def test_create_end_to_end_with_onnx_model(
    runner: CommandRunner[Bibooks], tmp_path: Path
) -> None:
    books = REPO_ROOT / "books" / "verne"
    for suffix in ("fr", "en"):
        lines = [
            line
            for line in (books / f"verne_{suffix}.txt")
            .read_text(encoding="utf-8")
            .splitlines()
            if line.strip()
        ]
        (tmp_path / f"book.{suffix}.txt").write_text(
            "\n".join(lines[:SAMPLE_LINES]), encoding="utf-8"
        )
    output = tmp_path / "book.epub"
    runner.invoke(
        "create",
        str(tmp_path / "book.fr.txt"),
        str(tmp_path / "book.en.txt"),
        "-o",
        str(output),
        "--src-lang",
        "fr",
        "--tgt-lang",
        "en",
        "--chapter-regex",
        "[IVX]+$",
        "--save-alignment-json",
    )
    with zipfile.ZipFile(output) as archive:
        assert archive.namelist()[0] == "mimetype"
    assert output.with_suffix(".align.json").exists()
