import logging
import posixpath
import re
import warnings
import zipfile
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import unquote
from xml.etree import ElementTree as ET

from bs4 import BeautifulSoup, Tag, XMLParsedAsHTMLWarning

from bibooks.domain import BookMetadata, Cover
from bibooks.extract.text import Paragraph, RawBook
from bibooks.extract.toc import (
    Navigation,
    TocLink,
    parse_nav,
    parse_ncx,
    resolve_links,
)

logger = logging.getLogger(__name__)

CONTAINER_PATH = "META-INF/container.xml"
CONTAINER_NS = "{urn:oasis:names:tc:opendocument:xmlns:container}"
OPF_NS = "{http://www.idpf.org/2007/opf}"
DC_NS = "{http://purl.org/dc/elements/1.1/}"
HTML_MEDIA_TYPES = ("application/xhtml+xml", "text/html")
NCX_MEDIA_TYPE = "application/x-dtbncx+xml"
BLOCK_TAGS = ("p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "div")
HEADING_TAGS = ("h1", "h2", "h3")
SKIPPED_ROLE = re.compile(
    r"(?<![a-z])(cover(page)?|toc|copyright)(?![a-z])", re.IGNORECASE
)

type Manifest = dict[str, ManifestItem]


@dataclass(frozen=True, slots=True)
class ManifestItem:
    id: str
    path: str
    media_type: str
    properties: frozenset[str]


@dataclass(frozen=True, slots=True)
class Document:
    path: str
    paragraphs: tuple[Paragraph, ...]
    anchors: dict[str, int]


def read_epub(path: Path) -> RawBook:
    """Paragraphs, table of contents and metadata of an EPUB, with non-content documents skipped."""
    try:
        with zipfile.ZipFile(path) as archive:
            return parse_epub(archive)
    except (KeyError, zipfile.BadZipFile, ET.ParseError) as e:
        msg = f"Not a valid EPUB: {path} ({e})"
        raise ValueError(msg) from e


def parse_epub(archive: zipfile.ZipFile) -> RawBook:
    opf_path = rootfile_path(archive)
    base = posixpath.dirname(opf_path)
    opf = ET.fromstring(archive.read(opf_path))  # noqa: S314
    manifest = manifest_items(opf, base)
    navigation = read_navigation(archive, manifest)
    roles = {**guide_roles(opf, base), **navigation.landmarks}
    paragraphs: list[Paragraph] = []
    anchors: dict[tuple[str, str], int] = {}
    for item in spine_items(opf, manifest, roles):
        document = read_document(archive, item.path)
        for anchor, offset in document.anchors.items():
            anchors[document.path, anchor] = len(paragraphs) + offset
        paragraphs.extend(document.paragraphs)
    toc = resolve_links(navigation.links, anchors)
    if not toc:
        toc = resolve_links(ncx_links(archive, manifest), anchors)
    return RawBook(
        paragraphs=tuple(paragraphs),
        toc=toc,
        metadata=read_metadata(archive, opf, manifest),
    )


def rootfile_path(archive: zipfile.ZipFile) -> str:
    container = ET.fromstring(archive.read(CONTAINER_PATH))  # noqa: S314
    rootfile = container.find(f".//{CONTAINER_NS}rootfile")
    if rootfile is None:
        msg = "container.xml has no rootfile"
        raise KeyError(msg)
    return rootfile.attrib["full-path"]


def archive_path(base: str, href: str) -> str:
    return posixpath.normpath(posixpath.join(base, unquote(href.partition("#")[0])))


def manifest_items(opf: ET.Element, base: str) -> Manifest:
    items = (
        ManifestItem(
            id=item.attrib["id"],
            path=archive_path(base, item.attrib["href"]),
            media_type=item.attrib.get("media-type", ""),
            properties=frozenset(item.attrib.get("properties", "").split()),
        )
        for item in opf.iterfind(f".//{OPF_NS}manifest/{OPF_NS}item")
    )
    return {item.id: item for item in items}


def guide_roles(opf: ET.Element, base: str) -> dict[str, str]:
    """EPUB2 guide reference types by archive path, for references to whole documents."""
    return {
        archive_path(base, ref.attrib["href"]): ref.attrib.get("type", "")
        for ref in opf.iterfind(f".//{OPF_NS}guide/{OPF_NS}reference")
        if "#" not in ref.attrib.get("href", "#")
    }


def spine_items(
    opf: ET.Element, manifest: Manifest, roles: dict[str, str]
) -> list[ManifestItem]:
    """Reading-order HTML documents except non-linear, navigation, cover, contents and copyright pages."""
    items: list[ManifestItem] = []
    for ref in opf.iterfind(f".//{OPF_NS}itemref"):
        item = manifest.get(ref.attrib["idref"])
        if item is None or item.media_type not in HTML_MEDIA_TYPES:
            continue
        if ref.attrib.get("linear") == "no" or "nav" in item.properties:
            continue
        label = f"{item.id} {posixpath.basename(item.path)} {roles.get(item.path, '')}"
        if SKIPPED_ROLE.search(label):
            continue
        items.append(item)
    return items


def parse_html(content: bytes) -> BeautifulSoup:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", XMLParsedAsHTMLWarning)
        return BeautifulSoup(content, "html.parser")


def read_navigation(archive: zipfile.ZipFile, manifest: Manifest) -> Navigation:
    nav = next((i for i in manifest.values() if "nav" in i.properties), None)
    if nav is None:
        return Navigation((), {})
    try:
        return parse_nav(parse_html(archive.read(nav.path)), nav.path)
    except KeyError:
        logger.warning("Navigation document %s is missing from the EPUB", nav.path)
        return Navigation((), {})


def ncx_links(archive: zipfile.ZipFile, manifest: Manifest) -> tuple[TocLink, ...]:
    ncx = next((i for i in manifest.values() if i.media_type == NCX_MEDIA_TYPE), None)
    if ncx is None:
        return ()
    try:
        return parse_ncx(archive.read(ncx.path), ncx.path)
    except (KeyError, ET.ParseError):
        logger.warning("Could not read the table of contents %s", ncx.path)
        return ()


def element_id(node: object) -> str:
    if not isinstance(node, Tag):
        return ""
    value = node.get("id") or (node.get("name") if node.name == "a" else None)
    return value if isinstance(value, str) else ""


def paragraph_text(tag: Tag) -> str:
    """Whitespace-collapsed text of an innermost block element, empty for any other element."""
    if tag.name not in BLOCK_TAGS or tag.find(list(BLOCK_TAGS)) is not None:
        return ""
    return " ".join(tag.get_text().split())


def read_document(archive: zipfile.ZipFile, path: str) -> Document:
    """Innermost block elements of an HTML document and the paragraph index each element id points to."""
    soup = parse_html(archive.read(path))
    for br in soup.find_all("br"):
        br.replace_with(" ")
    paragraphs: list[Paragraph] = []
    anchors = {"": 0}
    for tag in soup.find_all(name=True):
        if not isinstance(tag, Tag):
            continue
        text = paragraph_text(tag)
        nodes = [tag, *tag.find_all(name=True)] if text else [tag]
        for node in nodes:
            if node_id := element_id(node):
                anchors.setdefault(node_id, len(paragraphs))
        if text:
            paragraphs.append(Paragraph(text, tag.name in HEADING_TAGS))
    return Document(path, tuple(paragraphs), anchors)


def collapsed(value: str | None) -> str | None:
    if not value:
        return None
    return " ".join(value.split()) or None


def read_metadata(
    archive: zipfile.ZipFile, opf: ET.Element, manifest: Manifest
) -> BookMetadata:
    def dc_text(name: str) -> str | None:
        return collapsed(opf.findtext(f".//{DC_NS}{name}"))

    return BookMetadata(
        title=dc_text("title"),
        author=dc_text("creator"),
        language=dc_text("language"),
        date=dc_text("date"),
        publisher=dc_text("publisher"),
        description=dc_text("description"),
        source=dc_text("source"),
        cover=read_cover(archive, opf, manifest),
    )


def cover_item(opf: ET.Element, manifest: Manifest) -> ManifestItem | None:
    declared = next(
        (i for i in manifest.values() if "cover-image" in i.properties), None
    )
    if declared is not None:
        return declared
    for meta in opf.iterfind(f".//{OPF_NS}meta"):
        if meta.attrib.get("name") == "cover":
            return manifest.get(meta.attrib.get("content", ""))
    return None


def read_cover(
    archive: zipfile.ZipFile, opf: ET.Element, manifest: Manifest
) -> Cover | None:
    item = cover_item(opf, manifest)
    if item is None:
        return None
    try:
        return Cover(item.media_type, archive.read(item.path))
    except KeyError:
        logger.warning("Cover image %s is missing from the EPUB", item.path)
        return None
