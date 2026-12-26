import re
from bisect import bisect_left
from collections.abc import Sequence
from dataclasses import replace

from bibooks.domain import ChapterStart, ExtractedText


def kept_indices(
    sentences: Sequence[str], skip_start: int, skip_end: int, drop_regex: str | None
) -> list[int]:
    """Indices left after skipping edges and dropping sentences where drop_regex matches anywhere."""
    if skip_start < 0 or skip_end < 0:
        msg = "skip_start and skip_end must not be negative"
        raise ValueError(msg)
    pattern = re.compile(drop_regex) if drop_regex else None
    stop = max(len(sentences) - skip_end, 0)
    return [
        i
        for i in range(skip_start, stop)
        if pattern is None or not pattern.search(sentences[i])
    ]


def filter_sentences(
    sentences: Sequence[str],
    skip_start: int = 0,
    skip_end: int = 0,
    drop_regex: str | None = None,
) -> list[str]:
    """Drop leading and trailing sentences, then every sentence where drop_regex matches anywhere."""
    return [
        sentences[i] for i in kept_indices(sentences, skip_start, skip_end, drop_regex)
    ]


def apply_cleaning(
    extracted: ExtractedText,
    skip_start: int = 0,
    skip_end: int = 0,
    drop_regex: str | None = None,
) -> ExtractedText:
    """Clean the sentences and remap chapter starts onto the surviving sentences."""
    sentences = extracted.sentences
    kept = kept_indices(sentences, skip_start, skip_end, drop_regex)
    window_end = max(len(sentences) - skip_end, 0)
    starts: dict[int, ChapterStart] = {}
    for start in sorted(extracted.chapter_starts, key=lambda s: s.sentence_index):
        if not skip_start <= start.sentence_index < window_end:
            continue
        new_index = bisect_left(kept, start.sentence_index)
        if new_index < len(kept):
            starts[new_index] = replace(start, sentence_index=new_index)
    return ExtractedText(
        sentences=tuple(sentences[i] for i in kept),
        chapter_starts=tuple(starts[i] for i in sorted(starts)),
        metadata=extracted.metadata,
        gutenberg=extracted.gutenberg,
        marks=tuple(extracted.marks[i] for i in kept) if extracted.marks else (),
        notes=extracted.notes,
    )
