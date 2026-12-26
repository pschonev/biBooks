"""Operations on formatting marks. Offsets count code points of the text the marks belong to."""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from difflib import SequenceMatcher
from itertools import accumulate

from bibooks.domain import AlignedPair, Mark, Marks, RichText

ACUTE = "\u0301"


def shift(marks: Marks, by: int) -> Marks:
    return tuple(m._replace(start=m.start + by, end=m.end + by) for m in marks)


def join_marks(
    first: str, first_marks: Marks, second: str, second_marks: Marks
) -> Marks:
    """Marks of two texts joined with a space, or of the only non-empty one."""
    if not second:
        return first_marks
    return first_marks + shift(second_marks, len(first) + 1 if first else 0)


def split_marks(text: str, marks: Marks, pieces: Sequence[str]) -> list[Marks]:
    """Distribute the marks of a text over the sentences it was split into.

    Splitting may change whitespace but keeps every other character in order, so
    positions are compared by the number of non-space characters before them.
    """
    if not marks:
        return [()] * len(pieces)
    solid_before = [0, *accumulate(0 if c.isspace() else 1 for c in text)]
    result: list[Marks] = []
    begin = 0
    for piece in pieces:
        solid = [i for i, c in enumerate(piece) if not c.isspace()]
        end = begin + len(solid)
        found: list[Mark] = []
        for mark in marks:
            start, stop = solid_before[mark.start], solid_before[mark.end]
            if mark.start == mark.end:
                if begin < start <= end and not (mark.kind == "br" and start == end):
                    offset = solid[start - begin - 1] + 1
                    found.append(mark._replace(start=offset, end=offset))
                elif start == begin == 0:
                    found.append(mark._replace(start=0, end=0))
                continue
            first, last = max(start, begin) - begin, min(stop, end) - begin
            if first < last:
                found.append(mark._replace(start=solid[first], end=solid[last - 1] + 1))
        result.append(tuple(found))
        begin = end
    return result


def drop_prefix(rich: RichText, count: int) -> RichText:
    """The text without its first `count` characters."""
    return RichText(
        rich.text[count:],
        tuple(
            m._replace(start=max(m.start - count, 0), end=m.end - count)
            for m in rich.marks
            if m.end > count
        ),
    )


def offset_map(plain: str, display: str) -> list[int]:
    """Where each position of `plain` ends up in `display`, a version of it with stress marks."""
    offsets: list[int] = []
    j = 0
    for char in plain:
        while j < len(display) and display[j] == ACUTE != char:
            j += 1
        offsets.append(j)
        j += 1
    if len(display.replace(ACUTE, "")) == len(plain.replace(ACUTE, "")):
        return [*offsets, len(display)]
    mapped = [0] * (len(plain) + 1)
    for _, i1, i2, j1, j2 in SequenceMatcher(
        None, plain, display, autojunk=False
    ).get_opcodes():
        for i in range(i1, i2):
            mapped[i] = min(j1 + i - i1, j2)
    mapped[-1] = len(display)
    return mapped


def display_marks(plain: str, display: str, marks: Marks) -> Marks:
    """Move marks from the plain text onto its stress-marked version."""
    if plain == display or not marks:
        return marks
    offsets = offset_map(plain, display)
    return tuple(m._replace(start=offsets[m.start], end=offsets[m.end]) for m in marks)


@dataclass(frozen=True, slots=True)
class SideFormat:
    """Sentences of one side with their marks: none, or one entry per sentence."""

    sentences: Sequence[str]
    marks: Sequence[Marks] = ()

    def joined(self, indices: Sequence[int]) -> Marks:
        if not self.marks:
            return ()
        text = ""
        marks: Marks = ()
        for i in indices:
            marks = join_marks(text, marks, self.sentences[i], self.marks[i])
            text = f"{text} {self.sentences[i]}" if text else self.sentences[i]
        return marks


def format_pairs(
    pairs: Sequence[AlignedPair], source: SideFormat, target: SideFormat
) -> list[AlignedPair]:
    """Pairs with the marks of the sentences they are made of."""
    return [
        replace(
            p,
            source_marks=source.joined(p.source_indices),
            target_marks=target.joined(p.target_indices),
        )
        for p in pairs
    ]
