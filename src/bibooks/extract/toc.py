import posixpath
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from urllib.parse import unquote
from xml.etree import ElementTree as ET

from bs4 import BeautifulSoup, Tag

from bibooks.extract.text import RawEntry

NCX_NS = "{http://www.daisy.org/z3986/2005/ncx/}"


@dataclass(frozen=True, slots=True)
class TocLink:
    label: str
    path: str
    fragment: str


@dataclass(frozen=True, slots=True)
class Navigation:
    links: tuple[TocLink, ...]
    landmarks: Mapping[str, str]


def make_link(label: str, src: str, toc_path: str) -> TocLink:
    """Link whose target is resolved relative to the directory of the TOC file."""
    path, _, fragment = src.partition("#")
    target = (
        posixpath.normpath(posixpath.join(posixpath.dirname(toc_path), unquote(path)))
        if path
        else toc_path
    )
    return TocLink(" ".join(label.split()), target, unquote(fragment))


def anchors_of(nav: Tag) -> list[Tag]:
    return [a for a in nav.find_all("a", href=True) if isinstance(a, Tag)]


def parse_nav(soup: BeautifulSoup, nav_path: str) -> Navigation:
    """Table of contents and whole-document landmark types of an EPUB3 navigation document."""
    links: list[TocLink] = []
    landmarks: dict[str, str] = {}
    for nav in soup.find_all("nav"):
        if not isinstance(nav, Tag):
            continue
        kind = str(nav.get("epub:type", ""))
        if "landmarks" in kind:
            for a in anchors_of(nav):
                href = str(a["href"])
                if "#" not in href:
                    landmarks[make_link("", href, nav_path).path] = str(
                        a.get("epub:type", "")
                    )
        elif "toc" in kind and not links:
            links = [
                make_link(a.get_text(), str(a["href"]), nav_path)
                for a in anchors_of(nav)
            ]
    return Navigation(tuple(links), landmarks)


def parse_ncx(content: bytes, ncx_path: str) -> tuple[TocLink, ...]:
    """Table of contents of an EPUB2 NCX file in document order."""
    root = ET.fromstring(content)  # noqa: S314
    links: list[TocLink] = []
    for point in root.iter(f"{NCX_NS}navPoint"):
        label = point.findtext(f"{NCX_NS}navLabel/{NCX_NS}text")
        target = point.find(f"{NCX_NS}content")
        if label is None or target is None or "src" not in target.attrib:
            continue
        links.append(make_link(label, target.attrib["src"], ncx_path))
    return tuple(links)


def resolve_links(
    links: Sequence[TocLink], anchors: Mapping[tuple[str, str], int]
) -> tuple[RawEntry, ...]:
    """Entries positioned in the paragraph stream; links to documents outside it are dropped."""
    entries: list[RawEntry] = []
    for link in links:
        index = anchors.get((link.path, link.fragment), anchors.get((link.path, "")))
        if index is not None and link.label:
            entries.append(RawEntry(link.label, index))
    return tuple(entries)
