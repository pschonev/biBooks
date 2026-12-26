"""XHTML for text with marks, and the numbered notes of a chapter."""

from collections.abc import Callable, Mapping
from dataclasses import dataclass, field

from markupsafe import Markup, escape

from bibooks.domain import MarkKind, Marks, Notes, RichText, TranslationOptions

TAGS: Mapping[MarkKind, tuple[str, str]] = {
    "b": ("<strong>", "</strong>"),
    "i": ("<em>", "</em>"),
    "sc": ('<span class="sc">', "</span>"),
    "u": ("<u>", "</u>"),
    "s": ("<s>", "</s>"),
    "sup": ("<sup>", "</sup>"),
    "sub": ("<sub>", "</sub>"),
}


def inline_html(
    text: str,
    marks: Marks,
    reference: Callable[[str], str],
    *,
    passage: str | None = None,
) -> Markup:
    """Escaped text with properly nested tags, line breaks and note references."""
    size = len(text)
    ranges = [m for m in marks if m.kind in TAGS and m.start < m.end]
    points = [m for m in marks if m.kind in ("br", "note")]
    edges = {0, size, *(e for m in ranges + points for e in (m.start, m.end))}
    cuts = sorted(e for e in edges if 0 <= e <= size)
    parts: list[str] = []
    opened: list[MarkKind] = []
    # Split a passage link around real footnotes. Links must never nest, even
    # when an emphasis span crosses the footnote. Only the first link needs an id.
    breaks = {m.start for m in points if m.kind == "note"} if passage else set()
    linked = False
    first = True
    for position, following in zip(cuts, [*cuts[1:], size], strict=True):
        active = {m.kind for m in ranges if m.start <= position < m.end}
        while opened and (position in breaks or not active.issuperset(opened)):
            parts.append(TAGS[opened.pop()][1])
        if linked and (position in breaks or position == size):
            parts.append("</a>")
            linked = False
        parts.extend(
            "<br/>" if mark.note is None else reference(mark.note)
            for mark in points
            if mark.start == position
        )
        if passage and not linked and position < size:
            link_id = f' id="passage-{escape(passage)}"' if first else ""
            parts.append(
                f'<a{link_id} class="passage-link" href="#translation-{escape(passage)}" '
                'epub:type="noteref" role="doc-noteref">'
            )
            first = False
            linked = True
        for kind in TAGS:
            if kind in active and kind not in opened:
                parts.append(TAGS[kind][0])
                opened.append(kind)
        parts.append(str(escape(text[position:following])))
    parts.extend(TAGS[kind][1] for kind in reversed(opened))
    return Markup("".join(parts))  # noqa: S704


@dataclass(frozen=True, slots=True)
class BookSide:
    language: str
    notes: Notes


@dataclass(frozen=True, slots=True)
class NoteView:
    id: str
    ref_id: str
    number: int
    language: str
    paragraphs: tuple[Markup, ...]
    translation: bool = False

    @property
    def label(self) -> str:
        return f"T{self.number}" if self.translation else str(self.number)


@dataclass(slots=True)
class ChapterNotes:
    """Numbers the notes of one chapter in the order they are referred to, over both languages."""

    chapter: int
    options: TranslationOptions | None = None
    order: list[tuple[BookSide, str]] = field(default_factory=list)
    translations: list[NoteView] = field(default_factory=list)

    def bilingual(
        self,
        source: BookSide,
        target: BookSide,
        original: RichText,
        translated: RichText,
    ) -> tuple[Markup, Markup]:
        """Render a title or passage, keeping ordinary notes in reading order."""
        options = self.options
        number = len(self.translations) + 1
        name = f"c{self.chapter}-{number}"
        link_text = bool(
            options
            and options.marker == "invisible"
            and original.text.strip()
            and translated.text
        )
        left = inline_html(
            original.text,
            original.marks,
            lambda note: self.reference(source, note),
            passage=name if link_text else None,
        )
        right = self.render(target, translated.text, translated.marks)
        if options is None or not right:
            return left, right
        note = self.translation(target, right, number, name)
        if not link_text:
            # Even in whole-passage mode, an unmatched translation needs a link.
            label = options.label(note.label)
            left += Markup(
                '<sup class="noteref translation-ref"><a id="{}" href="#{}" '
                'epub:type="noteref" role="doc-noteref" aria-label="Translation {}">{}</a></sup>'
            ).format(note.ref_id, note.id, number, label)
        return left, Markup()

    def translation(
        self, side: BookSide, text: Markup, number: int, name: str
    ) -> NoteView:
        """One translation per passage, separate from the book's own notes."""
        note = NoteView(
            id=f"translation-{name}",
            ref_id=f"passage-{name}",
            number=number,
            language=side.language,
            paragraphs=(text,),
            translation=True,
        )
        self.translations.append(note)
        return note

    def number(self, side: BookSide, note: str) -> int:
        for n, (other, name) in enumerate(self.order, start=1):
            if other is side and name == note:
                return n
        self.order.append((side, note))
        return len(self.order)

    def reference(self, side: BookSide, note: str) -> str:
        """A link to the note, or nothing if the book has no such note."""
        if note not in side.notes:
            return ""
        first = not any(s is side and n == note for s, n in self.order)
        number = self.number(side, note)
        name = f"c{self.chapter}-{number}"
        link_id = f' id="ref-{name}"' if first else ""
        return (
            f'<sup class="noteref"><a{link_id} href="#note-{name}" epub:type="noteref"'
            f' role="doc-noteref">{number}</a></sup>'
        )

    def render(self, side: BookSide, text: str, marks: Marks) -> Markup:
        return inline_html(text, marks, lambda note: self.reference(side, note))

    def views(self) -> list[NoteView]:
        """All notes referred to so far, including those that other notes refer to."""
        found: list[NoteView] = []
        for number, (side, note) in enumerate(self.order, start=1):
            paragraphs: tuple[RichText, ...] = side.notes[note]
            name = f"c{self.chapter}-{number}"
            found.append(
                NoteView(
                    id=f"note-{name}",
                    ref_id=f"ref-{name}",
                    number=number,
                    language=side.language,
                    paragraphs=tuple(
                        self.render(side, p.text, p.marks) for p in paragraphs
                    ),
                )
            )
        return [*found, *self.translations]
