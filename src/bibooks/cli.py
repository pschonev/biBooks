import logging
from collections.abc import Callable
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Annotated

import cappa
import msgspec

from bibooks.config import (
    AlignerName,
    AlignmentConfig,
    AppConfig,
    BookConfig,
    EmbeddingBackendName,
    OutputConfig,
    SourceConfig,
    load_config,
)
from bibooks.domain import Layout, TranslationMarker, TranslationOptions
from bibooks.extract import apply_cleaning, extract_text
from bibooks.pipeline import run, run_project

logger = logging.getLogger(__name__)

HTTP_LOGGER = "httpx2"
HTTP_LOG_LEVEL = logging.WARNING
HANDLED_ERRORS = (
    msgspec.DecodeError,
    OSError,
    ValueError,
    ImportError,
    NotImplementedError,
)


@cappa.command(name="create", help="Align two texts and create a bilingual EPUB.")
@dataclass
class Create:
    source: Annotated[str, cappa.Arg(help="Source text (.txt or .epub).")]
    target: Annotated[str, cappa.Arg(help="Target text (.txt or .epub).")]
    output: Annotated[
        str, cappa.Arg(short="-o", long="--output", help="EPUB file to write.")
    ]
    layout: Annotated[Layout, cappa.Arg(long="--layout", help="Page layout.")] = (
        "alternating"
    )
    translation_marker: Annotated[
        TranslationMarker,
        cappa.Arg(long="--translation-marker", help="Marker for the footnotes layout."),
    ] = "numbered"
    custom_marker: Annotated[
        str,
        cappa.Arg(
            long="--custom-marker",
            help="Up to four characters to use with --translation-marker custom.",
        ),
    ] = ""
    src_lang: Annotated[
        str, cappa.Arg(long="--src-lang", help="Source language code.")
    ] = "en"
    tgt_lang: Annotated[
        str, cappa.Arg(long="--tgt-lang", help="Target language code.")
    ] = "de"
    title: Annotated[
        str | None,
        cappa.Arg(
            long="--title",
            help="Book title (default: source EPUB title, then file name).",
        ),
    ] = None
    author: Annotated[
        str | None,
        cappa.Arg(long="--author", help="Book author (default: source EPUB author)."),
    ] = None
    year: Annotated[
        str | None,
        cappa.Arg(long="--year", help="Publication year."),
    ] = None
    publisher: Annotated[
        str | None, cappa.Arg(long="--publisher", help="Book publisher.")
    ] = None
    description: Annotated[
        str | None, cappa.Arg(long="--description", help="Book description.")
    ] = None
    cover: Annotated[
        str | None,
        cappa.Arg(
            long="--cover", help="Cover image file (default: source EPUB cover)."
        ),
    ] = None
    chapter_regex: Annotated[
        str | None,
        cappa.Arg(
            long="--chapter-regex",
            help="Source sentences matching this regex start a chapter.",
        ),
    ] = None
    src_skip_start: Annotated[
        int,
        cappa.Arg(
            long="--src-skip-start", help="Source sentences to drop at the start."
        ),
    ] = 0
    src_skip_end: Annotated[
        int,
        cappa.Arg(long="--src-skip-end", help="Source sentences to drop at the end."),
    ] = 0
    src_drop_regex: Annotated[
        str | None,
        cappa.Arg(
            long="--src-drop-regex", help="Drop source sentences matching this regex."
        ),
    ] = None
    tgt_skip_start: Annotated[
        int,
        cappa.Arg(
            long="--tgt-skip-start", help="Target sentences to drop at the start."
        ),
    ] = 0
    tgt_skip_end: Annotated[
        int,
        cappa.Arg(long="--tgt-skip-end", help="Target sentences to drop at the end."),
    ] = 0
    tgt_drop_regex: Annotated[
        str | None,
        cappa.Arg(
            long="--tgt-drop-regex", help="Drop target sentences matching this regex."
        ),
    ] = None
    embedding_backend: Annotated[
        EmbeddingBackendName | None,
        cappa.Arg(
            long="--embedding-backend", help="Embedding backend (default: onnx)."
        ),
    ] = None
    model: Annotated[
        str | None, cappa.Arg(long="--model", help="Embedding model repository name.")
    ] = None
    onnx_file: Annotated[
        str | None,
        cappa.Arg(long="--onnx-file", help="ONNX file inside the model repository."),
    ] = None
    aligner: Annotated[
        AlignerName | None,
        cappa.Arg(long="--aligner", help="Aligner (default: vecalign)."),
    ] = None
    stress: Annotated[
        bool, cappa.Arg(long="--stress", help="Add Russian stress marks to the source.")
    ] = False
    save_alignment_json: Annotated[
        bool,
        cappa.Arg(
            long="--save-alignment-json",
            help="Also write the alignment next to the EPUB as .align.json.",
        ),
    ] = False
    join_short_pairs: Annotated[
        bool,
        cappa.Arg(
            long="--join-short-pairs",
            help="Join very short pairs with the pair before them.",
        ),
    ] = False

    def __call__(self) -> None:
        run_or_exit(lambda: run(self.to_config()))

    def to_config(self) -> AppConfig:
        defaults = AlignmentConfig()
        return AppConfig(
            book=BookConfig(
                title=self.title,
                author=self.author,
                year=self.year,
                publisher=self.publisher,
                description=self.description,
                cover=Path(self.cover) if self.cover else None,
                chapter_regex=self.chapter_regex,
            ),
            source=SourceConfig(
                path=Path(self.source),
                language=self.src_lang,
                stress=self.stress,
                skip_start=self.src_skip_start,
                skip_end=self.src_skip_end,
                drop_regex=self.src_drop_regex,
            ),
            target=SourceConfig(
                path=Path(self.target),
                language=self.tgt_lang,
                skip_start=self.tgt_skip_start,
                skip_end=self.tgt_skip_end,
                drop_regex=self.tgt_drop_regex,
            ),
            output=OutputConfig(
                path=Path(self.output),
                layout=self.layout,
                translation=TranslationOptions(
                    self.translation_marker, self.custom_marker
                ),
                join_short_pairs=self.join_short_pairs,
                save_alignment_json=self.save_alignment_json,
            ),
            alignment=AlignmentConfig(
                embedding_backend=self.embedding_backend or defaults.embedding_backend,
                model_name=self.model or defaults.model_name,
                onnx_file=self.onnx_file or defaults.onnx_file,
                aligner=self.aligner or defaults.aligner,
            ),
        )


@cappa.command(name="build", help="Create a bilingual EPUB from a TOML config file.")
@dataclass
class Build:
    config: Annotated[str, cappa.Arg(help="Path to the TOML config file.")]

    def __call__(self) -> None:
        run_or_exit(lambda: run(load_config(Path(self.config))))


@cappa.command(
    name="extract", help="Write the cleaned sentences of a book, one per line."
)
@dataclass
class Extract:
    book: Annotated[str, cappa.Arg(help="Book file (.txt or .epub).")]
    output: Annotated[
        str, cappa.Arg(short="-o", long="--output", help="Text file to write.")
    ]
    lang: Annotated[str, cappa.Arg(long="--lang", help="Language code.")] = "en"
    skip_start: Annotated[
        int, cappa.Arg(long="--skip-start", help="Sentences to drop at the start.")
    ] = 0
    skip_end: Annotated[
        int, cappa.Arg(long="--skip-end", help="Sentences to drop at the end.")
    ] = 0
    drop_regex: Annotated[
        str | None,
        cappa.Arg(long="--drop-regex", help="Drop sentences matching this regex."),
    ] = None

    def __call__(self) -> None:
        run_or_exit(lambda: write_extract(self))


def write_extract(command: Extract) -> Path:
    """Write the cleaned sentences of a book, one per line; returns the written file."""
    extracted = apply_cleaning(
        extract_text(Path(command.book), command.lang),
        command.skip_start,
        command.skip_end,
        command.drop_regex,
    )
    output = Path(command.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text("\n".join(extracted.sentences) + "\n", encoding="utf-8")
    logger.info(
        "Wrote %s (%d sentences, %d chapters found)",
        output,
        len(extracted.sentences),
        len(extracted.chapter_starts),
    )
    return output


@cappa.command(
    name="build-project",
    help="Create a bilingual EPUB from a .bibooks.json project without aligning again.",
)
@dataclass
class BuildProject:
    project: Annotated[str, cappa.Arg(help="Path to the .bibooks.json project file.")]
    output: Annotated[
        str, cappa.Arg(short="-o", long="--output", help="EPUB file to write.")
    ]
    stress: Annotated[
        bool, cappa.Arg(long="--stress", help="Add Russian stress marks to the source.")
    ] = False
    save_alignment_json: Annotated[
        bool,
        cappa.Arg(
            long="--save-alignment-json",
            help="Also write the alignment next to the EPUB as .align.json.",
        ),
    ] = False
    join_short_pairs: Annotated[
        bool,
        cappa.Arg(
            long="--join-short-pairs",
            help="Join very short pairs with the pair before them.",
        ),
    ] = False

    def __call__(self) -> None:
        run_or_exit(
            partial(
                run_project,
                Path(self.project),
                Path(self.output),
                join_short_pairs=self.join_short_pairs,
                stress=self.stress,
                save_alignment_json=self.save_alignment_json,
            )
        )


@dataclass
class Bibooks:
    """Create bilingual e-books from two parallel texts."""

    command: cappa.Subcommands[Create | Build | Extract | BuildProject]


def run_or_exit(action: Callable[[], Path]) -> None:
    """Run a command, turning expected user errors into a logged message and exit code 1."""
    try:
        output = action()
    except HANDLED_ERRORS as e:
        logger.error("%s", e)  # noqa: TRY400
        raise cappa.Exit(code=1) from e
    logger.info("Done: %s", output)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")
    logging.getLogger(HTTP_LOGGER).setLevel(HTTP_LOG_LEVEL)
    cappa.invoke(Bibooks)
