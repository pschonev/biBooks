"""Footnotes and endnotes of an EPUB: links to notes, and the notes they point to."""

import posixpath
import re
from collections.abc import Callable, Iterator, Sequence
from dataclasses import dataclass, field
from itertools import chain
from urllib.parse import unquote

from bs4 import BeautifulSoup, Tag

from bibooks.domain import RichText
from bibooks.extract.inline import HEADING_TAG, Styler, class_names, rich_text
from bibooks.marks import drop_prefix

TEXT_BLOCKS = ("p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "div")
NOTE_BLOCKS = ("p", "li", "blockquote", "div", "aside", "section", "dd", "td", "tr")
ALWAYS_WHOLE = ("li", "aside", "dd", "td", "tr")
MARKER_CORE = r"\d{1,4}[a-z]?|[*†‡§¶]{1,4}|[a-z]|[ivxlc]{1,7}"
MARKER = re.compile(rf"[\[({{]?\s*({MARKER_CORE})\s*[\])}}]?[.:]?", re.IGNORECASE)
LEADING_MARKER = re.compile(
    rf"[\[({{]?\s*({MARKER_CORE})(?!\w)\s*[\])}}]?[.:]?\s*", re.IGNORECASE
)
NOTE_NAME = re.compile(
    r"(foot|end|rear)-?_?notes?|(?<![a-z])(notes?|fn|ftn|nota|notas)(?![a-z])",
    re.IGNORECASE,
)
PAGE_NAME = re.compile(r"page|(?<![a-z])(pg|p)[_-]?\d", re.IGNORECASE)
RETURN_SYMBOLS = re.compile(r"[\s\[\]()↩↑↵⏎^←\ufe0e\ufe0f]*")
EMPTY_BRACKETS = re.compile(r"(\[\s*\]|\(\s*\))\s*")
LEFT_OVER = re.compile(r"(\[\s*\]|\(\s*\)|[\])])[.:]?\s*|[.:](?!\.)\s+")
RETURN_WORDS = re.compile(r"\W*(return|back|zurück|retour)\W*", re.IGNORECASE)
MAX_CONTINUATION = 10

type Location = tuple[str, str]
type SoupReader = Callable[[str], BeautifulSoup | None]
type StylerReader = Callable[[str], Styler]


@dataclass(frozen=True, slots=True)
class NoteLink:
    link: Tag
    path: str
    target: Tag
    target_path: str
    marker: str
    explicit: bool


@dataclass(slots=True)
class BookNotes:
    """Notes by id, reference links by `id(link)`, and `id()`s of elements that belong to notes."""

    notes: dict[str, tuple[RichText, ...]] = field(default_factory=dict)
    refs: dict[int, str] = field(default_factory=dict)
    bodies: set[int] = field(default_factory=set)


def attribute(tag: Tag, name: str) -> str:
    value = tag.get(name)
    return value if isinstance(value, str) else " ".join(value or ())


def roles(tag: Tag) -> str:
    return f"{attribute(tag, 'epub:type')} {attribute(tag, 'role')}"


def looks_named(tag: Tag, pattern: re.Pattern[str]) -> bool:
    names = f"{roles(tag)} {' '.join(class_names(tag))} {attribute(tag, 'id')}"
    return pattern.search(names) is not None


def element_ids(tag: Tag) -> Iterator[str]:
    for node in chain([tag], tag.find_all(name=True)):
        if isinstance(node, Tag):
            if found := attribute(node, "id"):
                yield found
            if node.name == "a" and (found := attribute(node, "name")):
                yield found


def location(path: str, href: str) -> Location | None:
    """Archive path and element id a link points to, or None for other links."""
    file, _, fragment = href.partition("#")
    if not fragment or ":" in file:
        return None
    if not file:
        return path, unquote(fragment)
    joined = posixpath.join(posixpath.dirname(path), unquote(file))
    return posixpath.normpath(joined), unquote(fragment)


def contains(outer: Tag, inner: Tag) -> bool:
    return outer is inner or any(parent is outer for parent in inner.parents)


def is_leading(block: Tag, inner: Tag) -> bool:
    """Whether nothing but whitespace and brackets precedes `inner` in `block`."""
    for text in block.find_all(string=True):
        if any(parent is inner for parent in text.parents):
            return True
        if text.strip(" \t\r\n\xa0[("):
            return is_before(inner, text)
    return True


def is_before(tag: Tag, text: object) -> bool:
    return any(node is text for node in tag.next_elements)


def text_block(tag: Tag) -> Tag | None:
    return next((p for p in tag.parents if p.name in TEXT_BLOCKS), None)


class NoteFinder:
    """Finds notes across documents, so notes in a separate file are matched to their references."""

    def __init__(self, soup_of: SoupReader, styler_of: StylerReader) -> None:
        self.soup_of = soup_of
        self.styler_of = styler_of
        self.ids: dict[str, dict[str, Tag]] = {}
        self.found = BookNotes()
        self.known: dict[int, str | None] = {}

    def element(self, place: Location) -> Tag | None:
        path, name = place
        if path not in self.ids:
            soup = self.soup_of(path)
            by_id: dict[str, Tag] = {}
            for tag in soup.find_all(name=True) if soup is not None else ():
                if not isinstance(tag, Tag):
                    continue
                keys = [attribute(tag, "id")]
                if tag.name == "a":
                    keys.append(attribute(tag, "name"))
                for key in filter(None, keys):
                    by_id.setdefault(key, tag)
            self.ids[path] = by_id
        return self.ids[path].get(name)

    def candidate(self, link: Tag, path: str) -> NoteLink | None:
        """A link that is declared as a note reference or whose text looks like a note marker."""
        place = location(path, attribute(link, "href"))
        if place is None or "backlink" in roles(link):
            return None
        explicit = "noteref" in roles(link)
        text = " ".join(link.get_text().split())
        marker = MARKER.fullmatch(text)
        if marker is None and not explicit:
            return None
        if not explicit:
            block = text_block(link)
            if block is None or is_leading(block, link):
                return None
        target = self.element(place)
        if target is None or (not explicit and looks_named(target, PAGE_NAME)):
            return None
        core = marker[1] if marker else text
        return NoteLink(link, path, target, place[0], core, explicit)

    def find(self, paths: Sequence[str]) -> BookNotes:
        """Collect the notes that links in these documents refer to, and links between notes."""
        documents = list(paths)
        links: list[NoteLink] = []
        for path in documents:
            soup = self.soup_of(path)
            for link in soup.find_all("a", href=True) if soup is not None else ():
                found = self.candidate(link, path) if isinstance(link, Tag) else None
                if found is None:
                    continue
                links.append(found)
                if found.target_path not in documents:
                    documents.append(found.target_path)
        targets = {id(link.target) for link in links}
        sources = {id(link.link) for link in links}
        accepted: list[tuple[NoteLink, list[Tag], str]] = []
        for link in links:
            key = id(link.target)
            if key not in self.known:
                body = self.body(link, targets, sources)
                name = None if body is None else f"n{len(accepted) + 1}"
                self.known[key] = name
                if body is not None and name is not None:
                    accepted.append((link, body, name))
            name = self.known[key]
            if name is not None:
                self.found.refs[id(link.link)] = name
        for _, body, _ in accepted:
            for tag in body:
                self.found.bodies.add(id(tag))
                self.found.bodies.update(id(t) for t in tag.find_all(name=True))
        for link, body, name in accepted:
            self.found.notes[name] = self.content(link, body)
        return self.found

    def body(
        self, link: NoteLink, targets: set[int], sources: set[int]
    ) -> list[Tag] | None:
        """The elements that make up a note, or None when the target does not look like one."""
        node = self.innermost(link.target)
        if node is None or not self.is_single(node, link, targets):
            return None
        while (
            isinstance(node.parent, Tag)
            and node.parent.name in NOTE_BLOCKS
            and (
                node.parent.name in ALWAYS_WHOLE or looks_named(node.parent, NOTE_NAME)
            )
            and is_leading(node.parent, node)
            and self.is_single(node.parent, link, targets)
        ):
            node = node.parent
        if not (link.explicit or self.is_note(link, node)):
            return None
        if not self.content(link, [node]):
            return None
        return [node, *self.continuation(node, targets, sources)]

    def innermost(self, target: Tag) -> Tag | None:
        if target.name in NOTE_BLOCKS:
            return target
        block = next((p for p in target.parents if p.name in NOTE_BLOCKS), None)
        empty = block is not None and not block.get_text(strip=True)
        if (
            block is not None
            and not empty
            and is_leading(block, target)
            and block.name != "section"
        ):
            return block
        anchor = block if block is not None and empty else target
        following = anchor.find_next_sibling()
        if (
            not anchor.get_text(strip=True)
            and isinstance(following, Tag)
            and following.name in NOTE_BLOCKS
        ):
            return following
        return None

    def is_single(self, node: Tag, link: NoteLink, targets: set[int]) -> bool:
        """Whether the element holds this note only: no other target, heading or the reference."""
        inside = [t for t in node.find_all(name=True) if isinstance(t, Tag)]
        return not contains(node, link.link) and not any(
            HEADING_TAG.fullmatch(t.name) or (id(t) in targets and t is not link.target)
            for t in inside
        )

    def is_note(self, link: NoteLink, node: Tag) -> bool:
        if looks_named(node, NOTE_NAME) or looks_named(link.target, NOTE_NAME):
            return True
        if any(self.returns(a, link) for a in node.find_all("a", href=True)):
            return True
        leading = LEADING_MARKER.match(" ".join(node.get_text().split()))
        return leading is not None and leading[1].casefold() == link.marker.casefold()

    def returns(self, link: Tag, reference: NoteLink) -> bool:
        """Whether a link in a note leads back to the block that refers to the note."""
        if "backlink" in roles(link):
            return True
        place = location(reference.target_path, attribute(link, "href"))
        if place is None or place[0] != reference.path:
            return False
        block = text_block(reference.link)
        return place[1] in element_ids(block if block is not None else reference.link)

    def continuation(
        self, node: Tag, targets: set[int], sources: set[int]
    ) -> list[Tag]:
        """Further paragraphs of a note, when another note follows them closely."""
        if node.name != "p":
            return []
        between: list[Tag] = []
        for sibling in node.find_next_siblings(limit=MAX_CONTINUATION + 1):
            if not isinstance(sibling, Tag):
                continue
            inside = [sibling, *sibling.find_all(name=True)]
            if any(id(t) in targets for t in inside):
                return between
            if sibling.name != "p" or any(id(t) in sources for t in inside):
                return []
            between.append(sibling)
        return []

    def content(self, link: NoteLink, body: Sequence[Tag]) -> tuple[RichText, ...]:
        """Paragraphs of a note without its own number and the links back to the text."""
        styler = self.styler_of(link.target_path)
        paragraphs: list[RichText] = []
        for tag in body:
            blocks = [
                t
                for t in tag.find_all(list(TEXT_BLOCKS))
                if isinstance(t, Tag) and t.find(list(TEXT_BLOCKS)) is None
            ]
            for block in blocks or [tag]:
                back = {
                    id(a)
                    for a in block.find_all("a", href=True)
                    if isinstance(a, Tag) and self.is_return_link(a, link)
                }
                paragraph = rich_text(block, styler, self.found.refs, back)
                if not paragraphs:
                    paragraph = without_marker(paragraph, link.marker)
                if paragraph.text and not RETURN_SYMBOLS.fullmatch(paragraph.text):
                    paragraphs.append(paragraph)
        return tuple(paragraphs)

    def is_return_link(self, link: Tag, reference: NoteLink) -> bool:
        text = link.get_text()
        if not self.returns(link, reference):
            return False
        return (
            RETURN_SYMBOLS.fullmatch(text) is not None
            or RETURN_WORDS.fullmatch(text) is not None
            or MARKER.fullmatch(" ".join(text.split())) is not None
            or "backlink" in roles(link)
        )


def without_marker(paragraph: RichText, marker: str) -> RichText:
    """Drop the note's own number, or the punctuation left over from its link."""
    text = paragraph.text
    leading = LEADING_MARKER.match(text)
    if leading is not None and leading[1].casefold() == marker.casefold():
        paragraph = drop_prefix(paragraph, leading.end())
        brackets = EMPTY_BRACKETS.match(paragraph.text)
        end = 0 if brackets is None else brackets.end()
        return drop_prefix(paragraph, end)
    left_over = LEFT_OVER.match(text)
    return paragraph if left_over is None else drop_prefix(paragraph, left_over.end())
