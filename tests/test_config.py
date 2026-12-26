from pathlib import Path

import msgspec
import pytest

from bibooks.config import AlignmentConfig, load_config

REPO_ROOT = Path(__file__).resolve().parent.parent

MINIMAL = """
[book]
title = "T"

[source]
path = "src.txt"
language = "en"

[target]
path = "../tgt.txt"
language = "de"

[output]
path = "out/book.epub"
"""


def write_config(tmp_path: Path, text: str) -> Path:
    directory = tmp_path / "conf"
    directory.mkdir()
    path = directory / "book.toml"
    path.write_text(text, encoding="utf-8")
    return path


def test_minimal_config_gets_defaults_and_resolved_paths(tmp_path: Path) -> None:
    config = load_config(write_config(tmp_path, MINIMAL))
    base = (tmp_path / "conf").resolve()
    assert config.book.title == "T"
    assert config.book.author is None
    assert config.book.cover is None
    assert config.book.chapter_regex is None
    assert config.source.skip_start == 0
    assert config.source.drop_regex is None
    assert config.source.path == base / "src.txt"
    assert config.target.path == (tmp_path / "tgt.txt").resolve()
    assert config.output.path == base / "out" / "book.epub"
    assert config.output.layout == "alternating"
    assert config.alignment == AlignmentConfig()


def test_translation_marker_settings(tmp_path: Path) -> None:
    text = (
        MINIMAL
        + 'layout = "footnotes"\ntranslation.marker = "custom"\ntranslation.custom = "§"\n'
    )
    options = load_config(write_config(tmp_path, text)).output.translation
    assert options.marker == "custom"
    assert options.custom == "§"


def test_legacy_vertical_layout_loads_as_alternating(tmp_path: Path) -> None:
    text = MINIMAL.replace(
        'path = "out/book.epub"', 'path = "o.epub"\nlayout = "vertical"'
    )
    assert load_config(write_config(tmp_path, text)).output.layout == "alternating"


def test_book_section_is_optional_and_cleaning_and_cover_are_resolved(
    tmp_path: Path,
) -> None:
    text = (
        MINIMAL.replace('[book]\ntitle = "T"\n', '[book]\ncover = "art/c.png"\n')
        .replace(
            'language = "en"', 'language = "en"\nskip_start = 3\ndrop_regex = "^x$"'
        )
        .replace('"out/book.epub"', '"o.epub"')
    )
    config = load_config(write_config(tmp_path, text))
    assert config.book.title is None
    assert config.book.cover == (tmp_path / "conf" / "art" / "c.png").resolve()
    assert config.source.skip_start == 3
    assert config.source.drop_regex == "^x$"
    without_book = text.split("[source]", maxsplit=1)[1]
    minimal = load_config(write_config_in(tmp_path, "[source]" + without_book))
    assert minimal.book.title is None


def write_config_in(tmp_path: Path, text: str) -> Path:
    directory = tmp_path / "conf2"
    directory.mkdir()
    path = directory / "book.toml"
    path.write_text(text, encoding="utf-8")
    return path


def test_unknown_field_is_rejected(tmp_path: Path) -> None:
    path = write_config(tmp_path, MINIMAL + "\n[alignment]\nbogus = 1\n")
    with pytest.raises(msgspec.ValidationError, match="bogus"):
        load_config(path)


def test_invalid_layout_is_rejected(tmp_path: Path) -> None:
    path = write_config(
        tmp_path,
        MINIMAL.replace(
            'path = "out/book.epub"', 'path = "o.epub"\nlayout = "diagonal"'
        ),
    )
    with pytest.raises(msgspec.ValidationError, match=r"layout|diagonal"):
        load_config(path)


def test_malformed_toml_is_a_decode_error(tmp_path: Path) -> None:
    with pytest.raises(msgspec.DecodeError):
        load_config(write_config(tmp_path, "[book\n"))


@pytest.mark.parametrize("name", ["verne"])
def test_shipped_configs_load(name: str) -> None:
    config = load_config(REPO_ROOT / "configs" / f"{name}.toml")
    assert config.source.path.exists()
    assert config.target.path.exists()
