from collections.abc import Sequence
from dataclasses import dataclass
from math import ceil

import numpy as np
from vecalign.dp_utils import (
    make_alignment_types,
    make_doc_embedding,
    vecalign,
    yield_overlaps,
)

from bibooks.core import AlignerBackend, Alignment, EmbeddingBackend

SEED = 42
MIN_MAX_SIZE = 2
MAX_SIZE_FULL_DP = 300
COSTS_SAMPLE_SIZE = 20000
NUM_SAMPLES_FOR_NORM = 100


@dataclass(frozen=True, slots=True)
class VecalignAligner(AlignerBackend):
    max_size: int = 8
    search_buffer: int = 10
    del_percentile_frac: float = 0.2

    def align(
        self,
        source: Sequence[str],
        target: Sequence[str],
        embedder: EmbeddingBackend,
    ) -> list[Alignment]:
        if self.max_size < MIN_MAX_SIZE:
            msg = f"max_size must be at least {MIN_MAX_SIZE}, got {self.max_size}"
            raise ValueError(msg)
        if not source:
            msg = "Source text has no sentences"
            raise ValueError(msg)
        if not target:
            msg = "Target text has no sentences"
            raise ValueError(msg)

        overlaps = vecalign_overlaps(source, target, self.max_size)
        embeddings = embedder.embed(overlaps)
        sent2line = {text: i for i, text in enumerate(overlaps)}
        source_vecs = make_doc_embedding(
            sent2line, embeddings, list(source), self.max_size
        )
        target_vecs = make_doc_embedding(
            sent2line, embeddings, list(target), self.max_size
        )

        seed_global_rng()
        stack = vecalign(
            vecs0=source_vecs,
            vecs1=target_vecs,
            final_alignment_types=make_alignment_types(self.max_size),
            del_percentile_frac=self.del_percentile_frac,
            width_over2=ceil(self.max_size / 2) + self.search_buffer,
            max_size_full_dp=MAX_SIZE_FULL_DP,
            costs_sample_size=COSTS_SAMPLE_SIZE,
            num_samps_for_norm=NUM_SAMPLES_FOR_NORM,
        )
        final = stack[0]
        return [
            Alignment(tuple(src), tuple(tgt), float(score))
            for (src, tgt), score in zip(
                final["final_alignments"],
                final["alignment_scores"],
                strict=True,
            )
        ]


def vecalign_overlaps(
    source: Sequence[str], target: Sequence[str], max_size: int
) -> list[str]:
    """Every sentence combination vecalign needs embedded, sorted and unique."""
    overlaps = set(yield_overlaps(list(source), max_size))
    overlaps.update(yield_overlaps(list(target), max_size))
    return sorted(overlaps)


def seed_global_rng() -> None:
    """Vecalign samples from numpy's global RNG; seed it for reproducible alignments."""
    np.random.seed(SEED)  # noqa: NPY002
