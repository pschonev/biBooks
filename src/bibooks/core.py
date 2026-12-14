import re
from abc import ABC, abstractmethod
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from math import ceil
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


def first_heading(
    pair: AlignedPair, source_sentences: Sequence[str], heading: re.Pattern[str]
) -> str | None:
    for i in pair.source_indices:
        sentence = source_sentences[i].strip()
        if heading.match(sentence):
            return sentence
    return None


def group_chapters(
    pairs: Sequence[AlignedPair],
    title_of: Callable[[AlignedPair], str | None],
    default_title: str,
) -> list[Chapter]:
    """Start a new chapter at each pair that has a title; earlier pairs form a default-titled chapter."""
    chapters: list[Chapter] = []
    title = default_title
    current: list[AlignedPair] = []
    for pair in pairs:
        found = title_of(pair)
        if found is not None:
            if current:
                chapters.append(Chapter(title, tuple(current)))
            title = found
            current = []
        current.append(pair)
    if current:
        chapters.append(Chapter(title, tuple(current)))
    return chapters


def split_chapters(
    pairs: Sequence[AlignedPair],
    source_sentences: Sequence[str],
    chapter_regex: str | None,
    default_title: str,
    chapter_starts: Sequence[ChapterStart] = (),
) -> list[Chapter]:
    """Split by regex if given, else at the extracted chapter starts, else keep one chapter."""
    if chapter_regex is not None:
        heading = re.compile(chapter_regex)
        return group_chapters(
            pairs, lambda p: first_heading(p, source_sentences, heading), default_title
        )
    titles = {start.sentence_index: start.title for start in chapter_starts}
    if not titles:
        return [Chapter(default_title, tuple(pairs))] if pairs else []
    return group_chapters(
        pairs,
        lambda p: next((titles[i] for i in p.source_indices if i in titles), None),
        default_title,
    )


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
