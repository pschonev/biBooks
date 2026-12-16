from collections.abc import Callable, Sequence
from dataclasses import dataclass

import pytest

from bibooks.aligners.vecalign import VecalignAligner
from bibooks.config import AlignmentConfig
from bibooks.core import (
    UNMATCHED_RUN_WARN,
    UNMATCHED_WARN_SHARE,
    AlignerBackend,
    Alignment,
    EmbeddingBackend,
    align_by_chapters,
    align_texts,
    make_aligner,
    split_chapters,
    summarize,
)
from bibooks.domain import AlignedPair, ChapterStart

SENTENCE_COUNT = 30

type EmbedderFactory = Callable[[list[str], list[str]], EmbeddingBackend]


@dataclass(frozen=True, slots=True)
class FixedAligner(AlignerBackend):
    alignments: list[Alignment]

    def align(
        self,
        source: Sequence[str],
        target: Sequence[str],
        embedder: EmbeddingBackend,
    ) -> list[Alignment]:
        del source, target, embedder
        return self.alignments


def numbered(prefix: str, count: int) -> list[str]:
    return [f"{prefix} sentence number c{i}" for i in range(count)]


def test_align_texts_joins_multi_sentence_sides(make_embedder: EmbedderFactory) -> None:
    source = ["a", "b", "c"]
    target = ["x", "y"]
    aligner = FixedAligner(
        [
            Alignment((0, 1), (0,), 0.9),
            Alignment((2,), (1,), 0.8),
            Alignment((), (), 0.0),
        ],
    )
    pairs = align_texts(source, target, make_embedder(source, target), aligner)
    assert [(p.source_text, p.target_text) for p in pairs] == [
        ("a b", "x"),
        ("c", "y"),
        ("", ""),
    ]
    assert pairs[0].source_indices == (0, 1)
    assert pairs[0].score == pytest.approx(0.9)


def test_vecalign_aligns_parallel_text_one_to_one(
    make_embedder: EmbedderFactory,
) -> None:
    source = numbered("source", SENTENCE_COUNT)
    target = numbered("target", SENTENCE_COUNT)
    pairs = align_texts(
        source, target, make_embedder(source, target), VecalignAligner(max_size=4)
    )
    assert len(pairs) == SENTENCE_COUNT
    assert all(p.source_indices == p.target_indices for p in pairs)
    assert [p.source_indices for p in pairs] == [(i,) for i in range(SENTENCE_COUNT)]


def test_vecalign_merges_two_source_sentences_into_one_target(
    make_embedder: EmbedderFactory,
) -> None:
    source = numbered("source", SENTENCE_COUNT)
    target = [
        "target merged c10 c11" if i == 10 else f"target sentence number c{i}"
        for i in range(SENTENCE_COUNT)
        if i != 11
    ]
    pairs = align_texts(
        source, target, make_embedder(source, target), VecalignAligner(max_size=4)
    )
    merged = [p for p in pairs if p.source_indices == (10, 11)]
    assert len(merged) == 1
    assert merged[0].target_text == "target merged c10 c11"
    assert merged[0].source_text == f"{source[10]} {source[11]}"


def test_vecalign_rejects_empty_input(make_embedder: EmbedderFactory) -> None:
    source = numbered("source", 3)
    with pytest.raises(ValueError, match="Target"):
        align_texts(source, [], make_embedder(source, []), VecalignAligner(max_size=4))


def one_to_one_pairs(sentences: list[str]) -> list[AlignedPair]:
    return [
        AlignedPair((i,), (i,), text, f"translated {text}", 1.0)
        for i, text in enumerate(sentences)
    ]


def test_split_chapters_uses_matching_pair_as_title_and_first_pair() -> None:
    sentences = ["preface", "CHAPTER I Start", "text", "CHAPTER II Next", "more"]
    chapters = split_chapters(
        one_to_one_pairs(sentences), sentences, r"CHAPTER .{1,4} .*", "Book"
    )
    assert [c.title for c in chapters] == ["Book", "CHAPTER I Start", "CHAPTER II Next"]
    assert [len(c.pairs) for c in chapters] == [1, 2, 2]
    assert chapters[1].pairs[0].source_text == "CHAPTER I Start"


def test_split_chapters_without_regex_is_single_chapter() -> None:
    sentences = ["a", "b"]
    chapters = split_chapters(one_to_one_pairs(sentences), sentences, None, "Book")
    assert len(chapters) == 1
    assert chapters[0].title == "Book"
    assert len(chapters[0].pairs) == 2


def test_split_chapters_regex_on_first_pair_has_no_untitled_chapter() -> None:
    sentences = ["I", "text"]
    chapters = split_chapters(
        one_to_one_pairs(sentences), sentences, r"I{1,3}(\s|$)", "Book"
    )
    assert [c.title for c in chapters] == ["I"]


def test_split_chapters_detects_heading_merged_into_a_larger_pair() -> None:
    sentences = ["PART ONE", "I", "BELA", "Body one.", "Body two.", "II", "Body three."]
    pairs = [
        AlignedPair((0, 1, 2), (0,), " ".join(sentences[:3]), "Bela", 0.9),
        AlignedPair((3,), (1,), sentences[3], "Eins", 1.0),
        AlignedPair((4, 5, 6), (2,), " ".join(sentences[4:]), "Zwei", 0.8),
    ]
    chapters = split_chapters(pairs, sentences, r"I{1,3}(\s|$)", "Book")
    assert [c.title for c in chapters] == ["I", "II"]
    assert [len(c.pairs) for c in chapters] == [2, 1]
    assert chapters[0].pairs[0].source_indices == (0, 1, 2)
    assert chapters[1].pairs[0].source_indices == (4, 5, 6)


def test_split_chapters_uses_chapter_starts_when_no_regex() -> None:
    sentences = ["front", "a", "b", "c", "d"]
    pairs = [
        AlignedPair((0, 1), (0,), "front a", "x", 1.0),
        AlignedPair((2,), (1,), "b", "y", 1.0),
        AlignedPair((3, 4), (2,), "c d", "z", 1.0),
    ]
    starts = [ChapterStart(1, "First"), ChapterStart(4, "Second")]
    chapters = split_chapters(pairs, sentences, None, "Book", starts)
    assert [c.title for c in chapters] == ["First", "Second"]
    assert [len(c.pairs) for c in chapters] == [2, 1]


def test_split_chapters_regex_wins_over_chapter_starts() -> None:
    sentences = ["CHAPTER I Start", "text", "other"]
    chapters = split_chapters(
        one_to_one_pairs(sentences),
        sentences,
        r"CHAPTER .{1,4} .*",
        "Book",
        [ChapterStart(2, "Ignored")],
    )
    assert [c.title for c in chapters] == ["CHAPTER I Start"]


def test_split_chapters_first_chapter_start_after_first_pair_keeps_default() -> None:
    sentences = ["a", "b", "c"]
    chapters = split_chapters(
        one_to_one_pairs(sentences), sentences, None, "Book", [ChapterStart(1, "B")]
    )
    assert [c.title for c in chapters] == ["Book", "B"]


def test_split_chapters_uses_target_starts_when_source_has_none() -> None:
    sentences = ["a", "b", "c"]
    chapters = split_chapters(
        one_to_one_pairs(sentences),
        sentences,
        None,
        "Book",
        (),
        [ChapterStart(1, "Zweites")],
    )
    assert [c.title for c in chapters] == ["Book", "Zweites"]
    assert [c.translated_title for c in chapters] == [None, None]
    assert [len(c.pairs) for c in chapters] == [1, 2]


def leading_title_pairs() -> list[AlignedPair]:
    return [
        AlignedPair((), (0,), "", "Bela.", 0.0),
        AlignedPair((0,), (1,), "a", "x", 1.0),
        AlignedPair((1,), (2,), "b", "y", 1.0),
    ]


def test_split_chapters_joins_leftover_pairs_to_first_source_chapter() -> None:
    chapters = split_chapters(
        leading_title_pairs(), ["a", "b"], None, "Book", [ChapterStart(0, "BELA")]
    )
    assert [c.title for c in chapters] == ["BELA"]
    assert [len(c.pairs) for c in chapters] == [3]


def test_split_chapters_joins_leftover_pairs_to_first_target_chapter() -> None:
    pairs = [
        AlignedPair((0,), (), "Bela.", "", 0.0),
        AlignedPair((1,), (0,), "a", "x", 1.0),
        AlignedPair((2,), (1,), "b", "y", 1.0),
    ]
    chapters = split_chapters(
        pairs, ["Bela.", "a", "b"], None, "Book", (), [ChapterStart(0, "BELA")]
    )
    assert [c.title for c in chapters] == ["BELA"]
    assert [len(c.pairs) for c in chapters] == [3]


def test_split_chapters_joins_leftover_pairs_to_first_regex_chapter() -> None:
    pairs = [
        AlignedPair((), (0,), "", "Titel", 0.0),
        AlignedPair((0,), (1,), "CHAPTER I Start", "x", 1.0),
        AlignedPair((1,), (2,), "text", "y", 1.0),
    ]
    chapters = split_chapters(
        pairs, ["CHAPTER I Start", "text"], r"CHAPTER .{1,4} .*", "Book"
    )
    assert [c.title for c in chapters] == ["CHAPTER I Start"]
    assert [len(c.pairs) for c in chapters] == [3]


def test_split_chapters_keeps_prologue_with_key_side_sentences() -> None:
    pairs = [
        AlignedPair((), (0,), "", "Titel", 0.0),
        AlignedPair((0,), (1,), "prologue", "x", 1.0),
        AlignedPair((1,), (2,), "a", "y", 1.0),
    ]
    chapters = split_chapters(
        pairs, ["prologue", "a"], None, "Book", [ChapterStart(1, "One")]
    )
    assert [c.title for c in chapters] == ["Book", "One"]
    assert [len(c.pairs) for c in chapters] == [2, 1]


def test_split_chapters_pairs_titles_when_both_sides_have_as_many_starts() -> None:
    sentences = ["a", "b", "c", "d"]
    chapters = split_chapters(
        one_to_one_pairs(sentences),
        sentences,
        None,
        "Book",
        [ChapterStart(0, "One"), ChapterStart(2, "Two")],
        [ChapterStart(2, "Zwei"), ChapterStart(0, "Eins")],
    )
    assert [(c.title, c.translated_title) for c in chapters] == [
        ("One", "Eins"),
        ("Two", "Zwei"),
    ]


def test_split_chapters_has_no_translated_title_when_start_counts_differ() -> None:
    sentences = ["a", "b", "c", "d"]
    chapters = split_chapters(
        one_to_one_pairs(sentences),
        sentences,
        None,
        "Book",
        [ChapterStart(0, "One"), ChapterStart(2, "Two")],
        [ChapterStart(0, "Eins")],
    )
    assert [c.title for c in chapters] == ["One", "Two"]
    assert [c.translated_title for c in chapters] == [None, None]


def chapter_corpus() -> tuple[list[str], list[str]]:
    return numbered("source", 24), numbered("target", 24)


def test_align_by_chapters_keeps_every_pair_inside_its_chapter(
    make_embedder: EmbedderFactory,
) -> None:
    source, target = chapter_corpus()
    starts = [0, 8, 16]
    pairs = align_by_chapters(
        source,
        target,
        starts,
        starts,
        make_embedder(source, target),
        VecalignAligner(max_size=4),
    )
    assert [p.source_indices for p in pairs] == [(i,) for i in range(24)]
    assert [p.target_indices for p in pairs] == [(i,) for i in range(24)]
    assert pairs[9].source_text == source[9]
    assert pairs[9].target_text == target[9]


def test_align_by_chapters_leaves_a_one_sided_segment_unmatched(
    make_embedder: EmbedderFactory,
) -> None:
    source = [f"source sentence number c{i}" for i in range(3, 24)]
    target = numbered("target", 24)
    pairs = align_by_chapters(
        source,
        target,
        [0, 12],
        [3, 15],
        make_embedder(source, target),
        VecalignAligner(max_size=4),
    )
    leading = pairs[:3]
    assert [(p.source_indices, p.target_indices) for p in leading] == [
        ((), (0,)),
        ((), (1,)),
        ((), (2,)),
    ]
    assert all(p.score == 0.0 for p in leading)
    assert [p.source_indices for p in pairs[3:]] == [(i,) for i in range(21)]
    assert [p.target_indices for p in pairs[3:]] == [(i,) for i in range(3, 24)]


def test_align_by_chapters_falls_back_to_whole_text_when_counts_differ(
    make_embedder: EmbedderFactory,
) -> None:
    source, target = chapter_corpus()
    embedder = make_embedder(source, target)
    aligner = VecalignAligner(max_size=4)
    whole = align_texts(source, target, embedder, aligner)
    assert align_by_chapters(source, target, [0, 8], [0], embedder, aligner) == whole
    assert align_by_chapters(source, target, [], [0, 8], embedder, aligner) == whole


def unmatched() -> AlignedPair:
    return AlignedPair((0,), (), "a", "", 0.0)


def matched(score: float) -> AlignedPair:
    return AlignedPair((0,), (0,), "a", "b", score)


def test_summarize_empty_alignment() -> None:
    report = summarize([])
    assert report.pair_count == 0
    assert report.unmatched_share == 0.0
    assert report.median_score == report.p90_score == 0.0
    assert report.longest_unmatched_run == (0, 0)
    assert report.warnings == ()


def test_summarize_healthy_alignment_has_no_warnings() -> None:
    pairs = [matched(s / 10) for s in range(1, 11)]
    pairs.insert(3, unmatched())
    report = summarize(pairs)
    assert report.pair_count == 11
    assert report.unmatched_count == 1
    assert report.median_score == pytest.approx(0.55)
    assert report.p90_score == pytest.approx(0.9)
    assert report.longest_unmatched_run == (1, 3)
    assert report.warnings == ()


def test_summarize_warns_on_unmatched_share() -> None:
    pairs = [matched(0.9)] * 17 + [unmatched()] * 3
    assert UNMATCHED_WARN_SHARE == 0.15
    report = summarize(pairs)
    assert report.unmatched_share == pytest.approx(0.15)
    assert len(report.warnings) == 1
    assert "15%" in report.warnings[0]


def test_summarize_warns_on_long_unmatched_run() -> None:
    pairs = [matched(0.9)] * 200
    pairs[50 : 50 + UNMATCHED_RUN_WARN] = [unmatched()] * UNMATCHED_RUN_WARN
    report = summarize(pairs)
    assert report.longest_unmatched_run == (UNMATCHED_RUN_WARN, 50)
    assert len(report.warnings) == 1
    assert "pair 50" in report.warnings[0]

    shorter = [matched(0.9)] * 200
    shorter[50 : 50 + UNMATCHED_RUN_WARN - 1] = [unmatched()] * (UNMATCHED_RUN_WARN - 1)
    assert summarize(shorter).warnings == ()


def test_sentalign_is_not_implemented() -> None:
    with pytest.raises(NotImplementedError, match="sentalign"):
        make_aligner(AlignmentConfig(aligner="sentalign"))
