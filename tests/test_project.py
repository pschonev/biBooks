import base64
import zipfile
from pathlib import Path

import msgspec
import pytest
from cappa.testing import CommandRunner

from bibooks.cli import Bibooks
from bibooks.project import (
    ChapterStartDTO,
    DeletedLineDTO,
    DeleteSentences,
    DropRegex,
    MarkChapter,
    ProjectFile,
    ProjectMetadata,
    ProjectPair,
    ProjectSettings,
    ProjectSide,
    RestoreSentences,
    SkipStart,
    SplitSentence,
    TitleChapter,
    UnmarkChapter,
    dump_project,
    load_project,
    project_to_pairs,
    validate_alignment,
)

PNG = b"\x89PNG fake"


def pair(
    source: list[int], target: list[int], score: float | None = 0.9
) -> ProjectPair:
    return ProjectPair(source=source, target=target, score=score)


def make_project(alignment: list[ProjectPair] | None = None) -> ProjectFile:
    return ProjectFile(
        metadata=ProjectMetadata(
            title="Tom & Jerry",
            author="A. Author",
            year="1915",
            cover_media_type="image/png",
            cover_base64=base64.b64encode(PNG).decode(),
            source_language="en",
            target_language="de",
        ),
        source=ProjectSide(
            language="en",
            file_name="a.epub",
            original_text="One. Two. Three.",
            cleanup=[SkipStart(1), DropRegex("^x$"), MarkChapter(0, "One")],
            sentences=["One.", "Two.", "Three."],
            chapter_starts=[
                ChapterStartDTO(sentence_index=0, title="One"),
                ChapterStartDTO(sentence_index=2, title="Two"),
            ],
        ),
        target=ProjectSide(language="de", sentences=["Eins.", "Zwei und drei."]),
        alignment=alignment or [pair([0], [0]), pair([1, 2], [1], None)],
        settings=ProjectSettings(layout="side-by-side"),
    )


def test_project_round_trips_with_stable_bytes() -> None:
    project = make_project()
    data = dump_project(project)
    assert load_project(data) == project
    assert dump_project(load_project(data)) == data
    assert b'"version":1' in data


def test_approved_pairs_round_trip_and_default_to_false() -> None:
    project = make_project(
        [
            pair([0], [0]),
            ProjectPair(source=[1, 2], target=[1], score=None, approved=True),
        ]
    )
    reloaded = load_project(dump_project(project))
    assert [p.approved for p in reloaded.alignment] == [False, True]
    data = msgspec.json.decode(dump_project(project))
    for entry in data["alignment"]:
        del entry["approved"]
    older = load_project(msgspec.json.encode(data))
    assert [p.approved for p in older.alignment] == [False, False]


def test_cleanup_steps_decode_by_tag() -> None:
    data = msgspec.json.encode(
        {
            "language": "en",
            "sentences": ["a"],
            "cleanup": [
                {"type": "delete_sentences", "indices": [1, 2]},
                {"type": "split_sentence", "index": 0, "at": 3},
            ],
        }
    )
    side = msgspec.json.decode(data, type=ProjectSide)
    assert side.cleanup == [DeleteSentences([1, 2]), SplitSentence(0, 3)]


def test_deleted_lines_and_restore_steps_round_trip_and_default_to_empty() -> None:
    project = make_project()
    side = msgspec.structs.replace(
        project.source,
        cleanup=[DeleteSentences([1]), RestoreSentences([1])],
        deleted=[
            DeletedLineDTO(position=0, text="Zero."),
            DeletedLineDTO(position=3, text="Four."),
        ],
    )
    edited = msgspec.structs.replace(project, source=side)
    data = dump_project(edited)
    assert load_project(data) == edited
    decoded = msgspec.json.decode(data)
    assert decoded["source"]["cleanup"][1] == {
        "type": "restore_sentences",
        "indices": [1],
    }
    assert decoded["source"]["deleted"][1] == {"position": 3, "text": "Four."}
    del decoded["source"]["deleted"]
    assert load_project(msgspec.json.encode(decoded)).source.deleted == []


def test_title_chapter_step_and_start_lines_round_trip_and_default_to_empty() -> None:
    project = make_project()
    side = msgspec.structs.replace(
        project.source,
        cleanup=[TitleChapter([0, 1], "Part One"), UnmarkChapter(2, 2)],
        chapter_starts=[
            ChapterStartDTO(sentence_index=0, title="Part One", lines=["I", "Bela"])
        ],
    )
    edited = msgspec.structs.replace(project, source=side)
    data = dump_project(edited)
    assert load_project(data) == edited
    decoded = msgspec.json.decode(data)
    assert decoded["source"]["cleanup"][0] == {
        "type": "title_chapter",
        "indices": [0, 1],
        "title": "Part One",
    }
    assert decoded["source"]["cleanup"][1]["restored"] == 2
    del decoded["source"]["chapter_starts"][0]["lines"]
    older = load_project(msgspec.json.encode(decoded))
    assert older.source.chapter_starts[0].lines == []


def test_unmark_chapter_without_restored_lines_decodes_from_older_files() -> None:
    data = b'{"language": "en", "sentences": [], "cleanup": [{"type": "unmark_chapter", "index": 3}]}'
    side = msgspec.json.decode(data, type=ProjectSide)
    assert side.cleanup == [UnmarkChapter(3)]


def test_build_project_cli_translates_chapter_titles_from_target_starts(
    tmp_path: Path,
) -> None:
    project = make_project()
    target = msgspec.structs.replace(
        project.target,
        chapter_starts=[
            ChapterStartDTO(sentence_index=0, title="Eins"),
            ChapterStartDTO(sentence_index=1, title="Zwei"),
        ],
    )
    project_path = tmp_path / "book.bibooks.json"
    project_path.write_bytes(
        dump_project(msgspec.structs.replace(project, target=target))
    )
    output = tmp_path / "book.epub"
    CommandRunner(Bibooks, color=False).invoke(
        "build-project", str(project_path), "-o", str(output)
    )
    with zipfile.ZipFile(output) as archive:
        first = archive.read("OEBPS/chapter_001.xhtml").decode()
        second = archive.read("OEBPS/chapter_002.xhtml").decode()
    assert ">Eins</p>" in first
    assert ">Zwei</p>" in second


@pytest.mark.parametrize("position", [-1, 4])
def test_deleted_line_outside_the_sentences_is_rejected(position: int) -> None:
    project = make_project()
    side = msgspec.structs.replace(
        project.source, deleted=[DeletedLineDTO(position=position, text="X")]
    )
    with pytest.raises(ValueError, match="deleted line"):
        dump_project(msgspec.structs.replace(project, source=side))


def test_unknown_cleanup_step_is_rejected() -> None:
    data = b'{"language": "en", "sentences": [], "cleanup": [{"type": "shuffle"}]}'
    with pytest.raises(msgspec.ValidationError, match="shuffle"):
        msgspec.json.decode(data, type=ProjectSide)


def test_unsupported_version_is_rejected() -> None:
    data = dump_project(make_project()).replace(b'"version":1', b'"version":2')
    with pytest.raises(msgspec.ValidationError):
        load_project(data)


@pytest.mark.parametrize(
    ("alignment", "message"),
    [
        ([pair([0], [0]), pair([2], [1])], "missing or out of order"),
        (
            [pair([0], [0]), pair([1, 2], [1]), pair([2], [])],
            "duplicate or out of order",
        ),
        ([pair([0], [0]), pair([2, 1], [1])], "not consecutive"),
        ([pair([0, 2], [0]), pair([1], [1])], "not consecutive"),
        ([pair([1], [0]), pair([0, 2], [1])], "missing or out of order"),
        ([pair([0, 1, 2], [0, 1]), pair([], [])], "no source and no target"),
        ([pair([0], [0]), pair([1], [1])], "source indices 2..2 are not in any pair"),
        ([pair([0, 1, 2], [0]), pair([], [1]), pair([], [2])], "outside"),
        ([pair([0, 1, 2], [1, 0])], "not consecutive"),
    ],
)
def test_invalid_alignments_are_rejected_with_a_precise_message(
    alignment: list[ProjectPair], message: str
) -> None:
    with pytest.raises(ValueError, match=message):
        validate_alignment(alignment, 3, 2)


def test_valid_alignment_with_omissions_passes() -> None:
    validate_alignment([pair([0], []), pair([1, 2], [0]), pair([], [1])], 3, 2)


def test_load_project_validates_the_alignment() -> None:
    project = make_project([pair([0], [0]), pair([2], [1])])
    data = msgspec.json.encode(project)
    with pytest.raises(ValueError, match="alignment pair 1"):
        load_project(data)


def test_dump_project_rejects_invalid_alignment() -> None:
    with pytest.raises(ValueError, match="not in any pair"):
        dump_project(make_project([pair([0], [0])]))


def test_chapter_start_outside_sentences_is_rejected() -> None:
    project = make_project()
    side = msgspec.structs.replace(
        project.source, chapter_starts=[ChapterStartDTO(sentence_index=9, title="X")]
    )
    with pytest.raises(ValueError, match="chapter start"):
        dump_project(msgspec.structs.replace(project, source=side))


def test_project_to_pairs_joins_sentences_and_defaults_manual_scores() -> None:
    pairs = project_to_pairs(make_project())
    assert [(p.source_text, p.target_text) for p in pairs] == [
        ("One.", "Eins."),
        ("Two. Three.", "Zwei und drei."),
    ]
    assert pairs[0].score == pytest.approx(0.9)
    assert pairs[1].score == pytest.approx(1.0)


def test_build_project_cli_writes_epub_with_chapters_and_cover(tmp_path: Path) -> None:
    project_path = tmp_path / "book.bibooks.json"
    project_path.write_bytes(dump_project(make_project()))
    output = tmp_path / "out" / "book.epub"
    CommandRunner(Bibooks, color=False).invoke(
        "build-project",
        str(project_path),
        "-o",
        str(output),
        "--save-alignment-json",
    )
    with zipfile.ZipFile(output) as archive:
        names = archive.namelist()
        assert names[0] == "mimetype"
        assert archive.testzip() is None
        assert {"OEBPS/chapter_001.xhtml", "OEBPS/chapter_002.xhtml"} <= set(names)
        assert "OEBPS/cover.png" in names
        assert archive.read("OEBPS/cover.png") == PNG
        opf = archive.read("OEBPS/content.opf").decode()
        assert "Tom &amp; Jerry" in opf
        assert "<dc:date>1915</dc:date>" in opf
        assert 'properties="cover-image"' in opf
        assert '<meta name="cover" content="cover-image"/>' in opf
        assert opf.index('idref="cover"') < opf.index('idref="chapter_1"')
        chapter = archive.read("OEBPS/chapter_002.xhtml").decode()
        assert "Two. Three." in chapter
    assert output.with_suffix(".align.json").exists()


def test_build_project_with_invalid_alignment_exits_with_error(tmp_path: Path) -> None:
    project_path = tmp_path / "bad.bibooks.json"
    project_path.write_bytes(msgspec.json.encode(make_project([pair([0], [0])])))
    with pytest.raises(SystemExit) as exit_info:
        CommandRunner(Bibooks, color=False).invoke(
            "build-project", str(project_path), "-o", str(tmp_path / "o.epub")
        )
    assert exit_info.value.code == 1


def test_build_project_stress_requires_russian_source(tmp_path: Path) -> None:
    project_path = tmp_path / "book.bibooks.json"
    project_path.write_bytes(dump_project(make_project()))
    with pytest.raises(SystemExit) as exit_info:
        CommandRunner(Bibooks, color=False).invoke(
            "build-project",
            str(project_path),
            "-o",
            str(tmp_path / "o.epub"),
            "--stress",
        )
    assert exit_info.value.code == 1


def test_build_project_stress_setting_in_file_requires_russian_source(
    tmp_path: Path,
) -> None:
    project = msgspec.structs.replace(
        make_project(), settings=ProjectSettings(stress=True)
    )
    project_path = tmp_path / "book.bibooks.json"
    project_path.write_bytes(dump_project(project))
    with pytest.raises(SystemExit) as exit_info:
        CommandRunner(Bibooks, color=False).invoke(
            "build-project", str(project_path), "-o", str(tmp_path / "o.epub")
        )
    assert exit_info.value.code == 1


def test_legacy_vertical_layout_loads_as_alternating() -> None:
    data = msgspec.json.decode(dump_project(make_project()))
    data["settings"]["layout"] = "vertical"
    loaded = load_project(msgspec.json.encode(data))
    assert loaded.settings.layout == "alternating"


def test_early_footnote_projects_keep_numbered_markers() -> None:
    data = msgspec.json.decode(dump_project(make_project()))
    data["settings"] = {"layout": "footnotes"}
    loaded = load_project(msgspec.json.encode(data))
    assert loaded.settings.translation.marker == "numbered"
    assert not loaded.settings.translation.custom


def test_project_without_stress_setting_loads_with_default() -> None:
    data = msgspec.json.decode(dump_project(make_project()))
    del data["settings"]["stress"]
    assert not load_project(msgspec.json.encode(data)).settings.stress


def test_project_without_join_short_setting_loads_with_default() -> None:
    data = msgspec.json.decode(dump_project(make_project()))
    data["settings"].pop("join_short_pairs", None)
    assert not load_project(msgspec.json.encode(data)).settings.join_short_pairs
