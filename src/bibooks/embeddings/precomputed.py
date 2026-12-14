from collections.abc import Mapping, Sequence
from dataclasses import dataclass

import numpy as np

from bibooks.core import EmbeddingBackend, EmbeddingMatrix


@dataclass(frozen=True, slots=True)
class PrecomputedEmbeddings(EmbeddingBackend):
    vectors: Mapping[str, EmbeddingMatrix]

    def embed(self, texts: Sequence[str]) -> EmbeddingMatrix:
        missing = [t for t in texts if t not in self.vectors]
        if missing:
            msg = f"No precomputed embedding for {len(missing)} text(s), first: {missing[0]!r}"
            raise KeyError(msg)
        return np.stack([self.vectors[t] for t in texts]).astype(np.float32)
