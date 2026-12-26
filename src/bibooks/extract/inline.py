"""Inline formatting of EPUB blocks: tags, simple CSS rules and inline styles become marks."""

import re
from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass, field

from bs4 import Tag
from bs4.element import CData, NavigableString

from bibooks.domain import Mark, MarkKind, RichText

HEADING_TAG = re.compile(r"h[1-6]")
TAG_KINDS: Mapping[str, MarkKind] = {
    "em": "i",
    "i": "i",
    "cite": "i",
    "dfn": "i",
    "var": "i",
    "strong": "b",
    "b": "b",
    "u": "u",
    "s": "s",
    "strike": "s",
    "del": "s",
    "sup": "sup",
    "sub": "sub",
}
CSS_COMMENT = re.compile(r"/\*.*?\*/", re.DOTALL)
CSS_RULE = re.compile(r"([^{}]+)\{([^{}]*)\}")
SIMPLE_SELECTOR = re.compile(r"([a-zA-Z][\w-]*)?(?:\.([\w-]+))?")
BOLD_MIN_WEIGHT = 600
OPENING_BRACKETS: Mapping[str, str] = {"[": "]", "(": ")"}

type Style = frozenset[MarkKind]
type StyleChange = Mapping[MarkKind, bool]
type CssRules = dict[tuple[str, str], dict[MarkKind, bool]]


def is_bold(weight: str) -> bool:
    return int(weight) >= BOLD_MIN_WEIGHT if weight.isdigit() else "bold" in weight


def parse_declarations(css: str) -> dict[MarkKind, bool]:
    """The formatting that a declaration block switches on or off."""
    change: dict[MarkKind, bool] = {}
    for declaration in css.split(";"):
        name, _, raw = declaration.partition(":")
        value = raw.replace("!important", "").strip().lower()
        if not value or value == "inherit":
            continue
        match name.strip().lower():
            case "font-style":
                change["i"] = value.startswith(("italic", "oblique"))
            case "font-weight":
                change["b"] = is_bold(value)
            case "font-variant" | "font-variant-caps":
                change["sc"] = "small-caps" in value
            case "vertical-align" if value in ("super", "sub", "baseline"):
                change["sup"] = value == "super"
                change["sub"] = value == "sub"
            case _:
                pass
    return change


def parse_css(css: str) -> CssRules:
    """Formatting rules with a plain `tag`, `.class` or `tag.class` selector; others are ignored."""
    rules: CssRules = {}
    for selectors, body in CSS_RULE.findall(CSS_COMMENT.sub("", css)):
        change = parse_declarations(body)
        if not change:
            continue
        for selector in selectors.split(","):
            found = SIMPLE_SELECTOR.fullmatch(selector.strip())
            if found is not None and selector.strip():
                key = ((found[1] or "").lower(), found[2] or "")
                rules.setdefault(key, {}).update(change)
    return rules


def class_names(tag: Tag) -> list[str]:
    value = tag.get("class")
    return value.split() if isinstance(value, str) else list(value or ())


@dataclass(frozen=True, slots=True)
class Styler:
    """Computes the formatting of elements, inherited from their ancestors."""

    rules: CssRules
    cache: dict[int, Style] = field(default_factory=dict)

    def style(self, tag: Tag) -> Style:
        known = self.cache.get(id(tag))
        if known is not None:
            return known
        parent = tag.parent
        inherited = self.style(parent) if isinstance(parent, Tag) else frozenset()
        kinds = set(inherited)
        if tag.name in TAG_KINDS:
            kinds.add(TAG_KINDS[tag.name])
        for change in self.changes(tag):
            for kind, enabled in change.items():
                (kinds.add if enabled else kinds.discard)(kind)
        style = frozenset(kinds)
        self.cache[id(tag)] = style
        return style

    def changes(self, tag: Tag) -> list[StyleChange]:
        classes = class_names(tag)
        keys = [(tag.name, ""), *(("", c) for c in classes)]
        keys.extend((tag.name, c) for c in classes)
        found: list[StyleChange] = [self.rules[k] for k in keys if k in self.rules]
        inline = tag.get("style")
        if isinstance(inline, str):
            found.append(parse_declarations(inline))
        return found


@dataclass(slots=True)
class RichTextBuilder:
    """Collects whitespace-collapsed text and the marks on it."""

    text: str = ""
    marks: list[Mark] = field(default_factory=list)
    open_since: dict[MarkKind, int] = field(default_factory=dict)
    space_pending: bool = False
    drop_closing: str = ""

    def add_text(self, raw: str, style: Style) -> None:
        if self.drop_closing:
            raw = raw.removeprefix(self.drop_closing)
            self.drop_closing = ""
        words = " ".join(raw.split())
        if not words:
            self.space_pending = self.space_pending or bool(raw)
            return
        if raw[0].isspace():
            self.space_pending = True
        end = len(self.text)
        if self.space_pending and self.text:
            self.text += " "
        for kind in [k for k in self.open_since if k not in style]:
            self.marks.append(Mark(kind, self.open_since.pop(kind), end))
        for kind in style:
            self.open_since.setdefault(kind, len(self.text))
        self.text += words
        self.space_pending = raw[-1].isspace()

    def add_break(self) -> None:
        self.marks.append(Mark("br", len(self.text), len(self.text)))
        self.space_pending = True

    def add_note(self, note: str) -> None:
        """Place a note reference after the text so far, dropping brackets around its marker."""
        closing = OPENING_BRACKETS.get(self.text[-1:])
        if closing is not None and not self.space_pending:
            self.text = self.text[:-1].rstrip()
            self.drop_closing = closing
        self.marks.append(Mark("note", len(self.text), len(self.text), note))

    def build(self) -> RichText:
        size = len(self.text)
        marks = [*self.marks, *(Mark(k, s, size) for k, s in self.open_since.items())]
        kept = (
            m._replace(start=min(m.start, size), end=min(m.end, size)) for m in marks
        )
        return RichText(
            self.text,
            tuple(
                sorted(
                    (m for m in kept if keeps_mark(m, size)),
                    key=lambda m: (m.start, m.end),
                )
            ),
        )


def keeps_mark(mark: Mark, size: int) -> bool:
    if mark.kind == "br":
        return 0 < mark.start < size
    return mark.kind == "note" or mark.start < mark.end


def rich_text(
    block: Tag,
    styler: Styler,
    note_refs: Mapping[int, str],
    skipped: Collection[int] = (),
) -> RichText:
    """Text and marks of a block; note reference links turn into note marks.

    `note_refs` and `skipped` are keyed by the `id()` of the element.
    """
    builder = RichTextBuilder()
    in_heading = HEADING_TAG.fullmatch(block.name) is not None

    def walk(node: Tag, add: Callable[[Tag], None]) -> None:
        style = styler.style(node)
        if in_heading:
            style -= {"b"}
        for child in node.children:
            if isinstance(child, Tag):
                add(child)
            elif type(child) in (NavigableString, CData):
                builder.add_text(str(child), style)

    def add(child: Tag) -> None:
        if id(child) in note_refs:
            builder.add_note(note_refs[id(child)])
        elif id(child) in skipped or child.name in ("script", "style", "template"):
            return
        elif child.name == "br":
            builder.add_break()
        else:
            walk(child, add)

    walk(block, add)
    built = builder.build()
    if in_heading and built.text:
        heading = Mark("h", 0, len(built.text))
        return RichText(built.text, (heading, *built.marks))
    return built
