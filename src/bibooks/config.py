from pathlib import Path
from typing import Literal

import msgspec

from bibooks.domain import Layout, TranslationOptions, upgrade_layout

# The model's training length; the browser reads it from the web manifest.
MAX_TOKENS = 128
EmbeddingBackendName = Literal["onnx", "sentence-transformers"]
AlignerName = Literal["vecalign", "sentalign"]


class SourceConfig(
    msgspec.Struct, frozen=True, forbid_unknown_fields=True, kw_only=True
):
    path: Path
    language: str
    stress: bool = False
    skip_start: int = 0
    skip_end: int = 0
    drop_regex: str | None = None


class AlignmentConfig(
    msgspec.Struct, frozen=True, forbid_unknown_fields=True, kw_only=True
):
    embedding_backend: EmbeddingBackendName = "onnx"
    model_name: str = "Xenova/paraphrase-multilingual-MiniLM-L12-v2"
    onnx_file: str = "onnx/model_quantized.onnx"
    aligner: AlignerName = "vecalign"
    batch_size: int = 32
    device: str = "cpu"
    max_alignment_size: int = 8
    search_buffer: int = 10


class OutputConfig(
    msgspec.Struct, frozen=True, forbid_unknown_fields=True, kw_only=True
):
    path: Path
    layout: Layout = "alternating"
    translation: TranslationOptions = TranslationOptions()
    join_short_pairs: bool = False
    save_alignment_json: bool = False


class BookConfig(msgspec.Struct, frozen=True, forbid_unknown_fields=True, kw_only=True):
    title: str | None = None
    author: str | None = None
    year: str | None = None
    publisher: str | None = None
    description: str | None = None
    cover: Path | None = None
    chapter_regex: str | None = None


class AppConfig(msgspec.Struct, frozen=True, forbid_unknown_fields=True, kw_only=True):
    book: BookConfig = msgspec.field(default_factory=BookConfig)
    source: SourceConfig
    target: SourceConfig
    output: OutputConfig
    alignment: AlignmentConfig = msgspec.field(default_factory=AlignmentConfig)


def decode_path(type_: type, obj: object) -> Path:
    """Decode hook turning TOML strings into paths."""
    if type_ is Path and isinstance(obj, str):
        return Path(obj)
    msg = f"Expected a string path, got {obj!r}"
    raise TypeError(msg)


def load_config(path: Path) -> AppConfig:
    """Load a TOML config, resolving relative paths against the config file's directory."""
    raw = upgrade_layout(msgspec.toml.decode(path.read_bytes()), "output")
    config = msgspec.convert(raw, AppConfig, dec_hook=decode_path)
    base = path.resolve().parent
    cover = config.book.cover
    return msgspec.structs.replace(
        config,
        book=config.book
        if cover is None
        else msgspec.structs.replace(config.book, cover=(base / cover).resolve()),
        source=msgspec.structs.replace(
            config.source, path=(base / config.source.path).resolve()
        ),
        target=msgspec.structs.replace(
            config.target, path=(base / config.target.path).resolve()
        ),
        output=msgspec.structs.replace(
            config.output, path=(base / config.output.path).resolve()
        ),
    )
