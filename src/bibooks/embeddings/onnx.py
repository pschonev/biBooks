from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
import numpy.typing as npt
from huggingface_hub import hf_hub_download
from huggingface_hub.utils import logging as hf_logging
from onnxruntime import InferenceSession
from tokenizers import Tokenizer
from tqdm import tqdm

from bibooks.config import MAX_TOKENS
from bibooks.core import EmbeddingBackend, EmbeddingMatrix

TOKENIZER_FILE = "tokenizer.json"


@dataclass(frozen=True, slots=True)
class OnnxEmbeddings(EmbeddingBackend):
    tokenizer: Tokenizer
    session: InferenceSession
    batch_size: int

    def embed(self, texts: Sequence[str]) -> EmbeddingMatrix:
        if not texts:
            msg = "No texts to embed"
            raise ValueError(msg)
        input_names = {i.name for i in self.session.get_inputs()}
        order = sorted(range(len(texts)), key=lambda i: len(texts[i]))
        pooled: list[EmbeddingMatrix] = []
        starts = range(0, len(texts), self.batch_size)
        for start in tqdm(starts, desc="Embedding", unit="batch"):
            batch = [texts[j] for j in order[start : start + self.batch_size]]
            pooled.append(self._embed_batch(batch, input_names))
        return np.concatenate(pooled)[np.argsort(order)]

    def _embed_batch(self, batch: list[str], input_names: set[str]) -> EmbeddingMatrix:
        encoded = self.tokenizer.encode_batch(batch)
        ids = np.array([e.ids for e in encoded], dtype=np.int64)
        mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
        feed: dict[str, npt.NDArray[np.int64]] = {
            "input_ids": ids,
            "attention_mask": mask,
        }
        if "token_type_ids" in input_names:
            feed["token_type_ids"] = np.zeros_like(ids)
        hidden = np.asarray(self.session.run(None, feed)[0], dtype=np.float32)
        weights = mask[..., None].astype(np.float32)
        return ((hidden * weights).sum(axis=1) / weights.sum(axis=1)).astype(np.float32)


def load_onnx_embeddings(
    model_name: str, onnx_file: str, batch_size: int
) -> OnnxEmbeddings:
    """Download tokenizer and model from the Hugging Face hub and build the session."""
    hf_logging.set_verbosity_error()
    tokenizer = Tokenizer.from_file(hf_hub_download(model_name, TOKENIZER_FILE))
    tokenizer.enable_truncation(max_length=MAX_TOKENS)
    tokenizer.enable_padding()
    session = InferenceSession(hf_hub_download(model_name, onnx_file))
    return OnnxEmbeddings(tokenizer=tokenizer, session=session, batch_size=batch_size)
