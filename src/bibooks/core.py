import re
from abc import ABC, abstractmethod
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, replace
from itertools import pairwise
from math import ceil
from operator import attrgetter
from statistics import median

import numpy as np
import numpy.typing as npt

from bibooks.config import AlignmentConfig
from bibooks.domain import AlignedPair, Chapter, ChapterStart

EmbeddingMatrix = npt.NDArray[np.float32]
SENTENCE_SEPARATOR = " "
UNMATCHED_WARN_SHARE = 0.15
UNMATCHED_RUN_WARN = 25
P90_FRACTION = 0.9


@dataclass(frozen=True, slots=True)
class Alignment:
    source_indices: tuple[int, ...]
    target_indices: tuple[int, ...]
    score: float


class EmbeddingBackend(ABC):
    @abstractmethod
    def embed(self, texts: Sequence[str]) -> EmbeddingMatrix:
        """Return a float32 matrix of shape (len(texts), dim), rows in input order."""


class AlignerBackend(ABC):
    @abstractmethod
    def align(
        self,
        source: Sequence[str],
        target: Sequence[str],
        embedder: EmbeddingBackend,
    ) -> list[Alignment]:
        """Align two sentence lists; empty index tuples mark deletions."""


def join_sentences(sentences: Sequence[str], indices: tuple[int, ...]) -> str:
    return SENTENCE_SEPARATOR.join(sentences[i] for i in indices)


def align_texts(
    source: Sequence[str],
    target: Sequence[str],
    embedder: EmbeddingBackend,
    aligner: AlignerBackend,
) -> list[AlignedPair]:
    return [
        AlignedPair(
            source_indices=a.source_indices,
            target_indices=a.target_indices,
            source_text=join_sentences(source, a.source_indices),
            target_text=join_sentences(target, a.target_indices),
            score=a.score,
        )
        for a in aligner.align(source, target, embedder)
    ]


def segments(starts: Sequence[int], count: int) -> list[range]:
    """Index ranges before the first start and from each start to the next."""
    edges = [0, *sorted(starts), count]
    return [range(a, b) for a, b in pairwise(edges)]


def align_segment(
    source: Sequence[str],
    target: Sequence[str],
    source_range: range,
    target_range: range,
    embedder: EmbeddingBackend,
    aligner: AlignerBackend,
) -> list[AlignedPair]:
    """Align one chapter's sentences; indices stay global, a one-sided chapter is all unmatched."""
    if not source_range:
        return [AlignedPair((), (i,), "", target[i], 0.0) for i in target_range]
    if not target_range:
        return [AlignedPair((i,), (), source[i], "", 0.0) for i in source_range]
    pairs = align_texts(
        source[source_range.start : source_range.stop],
        target[target_range.start : target_range.stop],
        embedder,
        aligner,
    )
    return [
        replace(
            p,
            source_indices=tuple(i + source_range.start for i in p.source_indices),
            target_indices=tuple(i + target_range.start for i in p.target_indices),
        )
        for p in pairs
    ]


def align_by_chapters(
    source: Sequence[str],
    target: Sequence[str],
    source_starts: Sequence[int],
    target_starts: Sequence[int],
    embedder: EmbeddingBackend,
    aligner: AlignerBackend,
) -> list[AlignedPair]:
    """Align chapter by chapter when both sides have as many chapter starts, else the whole text at once."""
    if not source_starts or len(source_starts) != len(target_starts):
        return align_texts(source, target, embedder, aligner)
    pairs: list[AlignedPair] = []
    for source_range, target_range in zip(
        segments(source_starts, len(source)),
        segments(target_starts, len(target)),
        strict=True,
    ):
        pairs.extend(
            align_segment(source, target, source_range, target_range, embedder, aligner)
        )
    return pairs


def first_heading(
    pair: AlignedPair, source_sentences: Sequence[str], heading: re.Pattern[str]
) -> str | None:
    for i in pair.source_indices:
        sentence = source_sentences[i].strip()
        if heading.match(sentence):
            return sentence
    return None


def heading_at(
    indices: Sequence[int],
    starts: Mapping[int, ChapterStart],
    translations: Mapping[int, ChapterStart],
) -> Chapter | None:
    """An empty chapter titled after the start at one of these sentences."""
    for i in indices:
        if i in starts:
            start, translation = starts[i], translations.get(i)
            return Chapter(
                start.title,
                (),
                None if translation is None else translation.title,
                start.notes,
                () if translation is None else translation.notes,
            )
    return None


def translated_starts(
    source_starts: Sequence[ChapterStart], target_starts: Sequence[ChapterStart]
) -> dict[int, ChapterStart]:
    """The n-th target start for the n-th source start, only when both sides have as many."""
    if len(source_starts) != len(target_starts):
        return {}
    by_index = attrgetter("sentence_index")
    return {
        s.sentence_index: t
        for s, t in zip(
            sorted(source_starts, key=by_index),
            sorted(target_starts, key=by_index),
            strict=True,
        )
    }


def group_chapters(
    pairs: Sequence[AlignedPair],
    heading_of: Callable[[AlignedPair], Chapter | None],
    default_title: str,
    key_indices: Callable[[AlignedPair], Sequence[int]],
) -> list[Chapter]:
    """Start a chapter at each heading; leading pairs without key-side sentences join the first chapter."""
    chapters: list[Chapter] = []
    heading = Chapter(default_title, ())
    current: list[AlignedPair] = []
    titled = False
    for pair in pairs:
        found = heading_of(pair)
        if found is not None:
            if titled or any(key_indices(p) for p in current):
                chapters.append(replace(heading, pairs=tuple(current)))
                current = []
            heading = found
            titled = True
        current.append(pair)
    if current:
        chapters.append(replace(heading, pairs=tuple(current)))
    return chapters


def split_chapters(
    pairs: Sequence[AlignedPair],
    source_sentences: Sequence[str],
    chapter_regex: str | None,
    default_title: str,
    chapter_starts: Sequence[ChapterStart] = (),
    target_starts: Sequence[ChapterStart] = (),
) -> list[Chapter]:
    """Split by regex if given, else at the source chapter starts, else at the target ones, else keep one chapter."""
    if chapter_regex is not None:
        heading = re.compile(chapter_regex)

        def regex_heading(pair: AlignedPair) -> Chapter | None:
            found = first_heading(pair, source_sentences, heading)
            return None if found is None else Chapter(found, ())

        return group_chapters(
            pairs, regex_heading, default_title, attrgetter("source_indices")
        )
    source_titles = {start.sentence_index: start for start in chapter_starts}
    if source_titles:
        translations = translated_starts(chapter_starts, target_starts)
        return group_chapters(
            pairs,
            lambda p: heading_at(p.source_indices, source_titles, translations),
            default_title,
            attrgetter("source_indices"),
        )
    target_titles = {start.sentence_index: start for start in target_starts}
    if target_titles:
        return group_chapters(
            pairs,
            lambda p: heading_at(p.target_indices, target_titles, {}),
            default_title,
            attrgetter("target_indices"),
        )
    return [Chapter(default_title, tuple(pairs))] if pairs else []


@dataclass(frozen=True, slots=True)
class QualityReport:
    pair_count: int
    unmatched_count: int
    unmatched_share: float
    median_score: float
    p90_score: float
    longest_unmatched_run: tuple[int, int]
    warnings: tuple[str, ...]


def is_unmatched(pair: AlignedPair) -> bool:
    return not pair.source_indices or not pair.target_indices


def longest_run(pairs: Sequence[AlignedPair]) -> tuple[int, int]:
    """(length, start pair index) of the longest run of consecutive unmatched pairs."""
    best_length = best_start = length = 0
    for i, pair in enumerate(pairs):
        length = length + 1 if is_unmatched(pair) else 0
        if length > best_length:
            best_length, best_start = length, i - length + 1
    return best_length, best_start


def percentile(sorted_values: Sequence[float], fraction: float) -> float:
    """Nearest-rank percentile of an ascending list, 0.0 when empty."""
    if not sorted_values:
        return 0.0
    rank = ceil(fraction * len(sorted_values))
    return sorted_values[max(rank - 1, 0)]


def summarize(pairs: Sequence[AlignedPair]) -> QualityReport:
    """Alignment quality figures and warnings for a finished alignment."""
    unmatched = sum(1 for p in pairs if is_unmatched(p))
    scores = sorted(p.score for p in pairs if not is_unmatched(p))
    share = unmatched / len(pairs) if pairs else 0.0
    run_length, run_start = longest_run(pairs)
    warnings: list[str] = []
    if share >= UNMATCHED_WARN_SHARE:
        warnings.append(
            f"{share:.0%} of the pairs have no counterpart; the texts may be different editions or badly cleaned"
        )
    if run_length >= UNMATCHED_RUN_WARN:
        warnings.append(
            f"{run_length} consecutive unmatched pairs starting at pair {run_start}; check for a missing or extra section"
        )
    return QualityReport(
        pair_count=len(pairs),
        unmatched_count=unmatched,
        unmatched_share=share,
        median_score=median(scores) if scores else 0.0,
        p90_score=percentile(scores, P90_FRACTION),
        longest_unmatched_run=(run_length, run_start),
        warnings=tuple(warnings),
    )


def make_embedder(config: AlignmentConfig) -> EmbeddingBackend:
    match config.embedding_backend:
        case "onnx":
            from bibooks.embeddings.onnx import load_onnx_embeddings  # noqa: PLC0415

            return load_onnx_embeddings(
                config.model_name, config.onnx_file, config.batch_size
            )
        case "sentence-transformers":
            from bibooks.embeddings.sentence_transformers import (  # noqa: PLC0415
                SentenceTransformersEmbeddings,
            )

            return SentenceTransformersEmbeddings(
                config.model_name, config.device, config.batch_size
            )
        case other:
            msg = f"Unknown embedding backend: {other!r}"
            raise ValueError(msg)


def make_aligner(config: AlignmentConfig) -> AlignerBackend:
    match config.aligner:
        case "vecalign":
            from bibooks.aligners.vecalign import VecalignAligner  # noqa: PLC0415

            return VecalignAligner(
                max_size=config.max_alignment_size,
                search_buffer=config.search_buffer,
            )
        case "sentalign":
            msg = "The 'sentalign' aligner is not implemented yet; use 'vecalign'."
            raise NotImplementedError(msg)
        case other:
            msg = f"Unknown aligner: {other!r}"
            raise ValueError(msg)
