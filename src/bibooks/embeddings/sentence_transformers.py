from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import numpy as np

from bibooks.core import EmbeddingBackend, EmbeddingMatrix

if TYPE_CHECKING:
    from sentence_transformers import SentenceTransformer


@dataclass(frozen=True, slots=True)
class SentenceTransformersEmbeddings(EmbeddingBackend):
    model_name: str
    device: str
    batch_size: int
    model: "SentenceTransformer" = field(init=False, repr=False)

    def __post_init__(self) -> None:
        try:
            from sentence_transformers import SentenceTransformer  # noqa: PLC0415
        except ImportError as e:
            msg = "The sentence-transformers backend needs the 'torch' extra: install bibooks[torch]"
            raise ImportError(msg) from e
        object.__setattr__(
            self, "model", SentenceTransformer(self.model_name, device=self.device)
        )

    def embed(self, texts: Sequence[str]) -> EmbeddingMatrix:
        encoded = self.model.encode(
            list(texts),
            batch_size=self.batch_size,
            convert_to_numpy=True,
            show_progress_bar=True,
        )
        return np.asarray(encoded, dtype=np.float32)
