import hashlib
import re
import zipfile
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from textwrap import dedent

import numpy as np
import numpy.typing as npt
import pytest
from vecalign.dp_utils import layer

from bibooks.aligners.vecalign import vecalign_overlaps
from bibooks.embeddings.precomputed import PrecomputedEmbeddings

DIM = 128
MAX_SIZE = 4
MERGE_NOISE = 0.5
CONCEPT = re.compile(r"\bc\d+\b")

CONTAINER = """<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
"""

OPF = """<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:test</dc:identifier>
    {metadata}
  </metadata>
  <manifest>
    {manifest}
  </manifest>
  <spine>
    {spine}
  </spine>
  {guide}
</package>
"""

NCX = """<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <navMap>
    {points}
  </navMap>
</ncx>
"""

PAGE = """<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>t</title></head>
<body>
{body}
</body>
</html>
"""

NAV = """<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<head><title>nav</title></head>
<body>
<nav epub:type="toc"><ol>
{items}
</ol></nav>
</body>
</html>
"""

type EmbedderFactory = Callable[[list[str], list[str]], PrecomputedEmbeddings]


@dataclass(frozen=True, slots=True)
class EpubKit:
    """Builders for tiny hand-written EPUBs, independent of bibooks.ebook."""

    make_epub: Callable[..., Path]
    page: Callable[[str], str]
    ncx: Callable[[Sequence[tuple[str, str]]], str]
    nav: Callable[[Sequence[tuple[str, str]]], str]


def page(body: str) -> str:
    return PAGE.format(body=dedent(body).strip())


def ncx(entries: Sequence[tuple[str, str]]) -> str:
    """NCX document for (label, src) entries."""
    points = "\n".join(
        f'<navPoint id="n{i}" playOrder="{i}"><navLabel><text>{label}</text></navLabel>'
        f'<content src="{src}"/></navPoint>'
        for i, (label, src) in enumerate(entries, start=1)
    )
    return NCX.format(points=points)


def nav(entries: Sequence[tuple[str, str]]) -> str:
    """EPUB3 navigation document for (label, href) entries."""
    items = "\n".join(
        f'<li><a href="{href}">{label}</a></li>' for label, href in entries
    )
    return NAV.format(items=items)


def make_epub(
    path: Path,
    documents: Mapping[str, str],
    *,
    nonlinear: Collection[str] = (),
    metadata: str = "",
    toc_ncx: str | None = None,
    toc_nav: str | None = None,
    guide: str = "",
    manifest_extra: str = "",
    extra_files: Mapping[str, bytes] | None = None,
) -> Path:
    """Write an EPUB whose documents are keyed by file name; the item id is the file stem."""
    items = [
        f'<item id="{Path(name).stem}" href="{name}" media-type="application/xhtml+xml"/>'
        for name in documents
    ]
    order = [Path(name).stem for name in documents]
    if toc_ncx is not None:
        items.append(
            '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'
        )
    if toc_nav is not None:
        items.append(
            '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>'
        )
        order.append("nav")
    itemrefs = [
        f'<itemref idref="{i}" linear="no"/>'
        if i in nonlinear
        else f'<itemref idref="{i}"/>'
        for i in order
    ]
    files: dict[str, bytes] = {
        "mimetype": b"application/epub+zip",
        "META-INF/container.xml": CONTAINER.encode(),
        "OEBPS/content.opf": OPF.format(
            metadata=metadata,
            manifest="\n".join([*items, manifest_extra]),
            spine="\n".join(itemrefs),
            guide=guide,
        ).encode(),
    }
    files.update({f"OEBPS/{n}": c.encode() for n, c in documents.items()})
    if toc_ncx is not None:
        files["OEBPS/toc.ncx"] = toc_ncx.encode()
    if toc_nav is not None:
        files["OEBPS/nav.xhtml"] = toc_nav.encode()
    files.update({f"OEBPS/{n}": c for n, c in (extra_files or {}).items()})
    with zipfile.ZipFile(path, "w") as archive:
        for name, content in files.items():
            archive.writestr(name, content)
    return path


def concept_vector(concept: str) -> npt.NDArray[np.float32]:
    seed = int.from_bytes(concept.encode(), "big") % (2**32)
    return np.random.default_rng(seed).normal(size=DIM).astype(np.float32)


def sentence_vector(sentence: str) -> npt.NDArray[np.float32]:
    """Sum of the vectors of the concept tokens (c0, c1, ...) in the sentence."""
    concepts = CONCEPT.findall(sentence)
    return np.sum([concept_vector(c) for c in concepts], axis=0, dtype=np.float32)


def merge_noise(text: str) -> npt.NDArray[np.float32]:
    """Per-overlap noise: like real embeddings, joined sentences never match exactly.

    Without it a 2:2 merge ties with two 1:1 matches and the platform's float
    rounding decides the alignment.
    """
    seed = int.from_bytes(hashlib.sha256(text.encode()).digest()[:4], "big")
    return MERGE_NOISE * np.random.default_rng(seed).normal(size=DIM).astype(np.float32)


def overlap_vectors(
    lines: list[str], max_size: int
) -> dict[str, npt.NDArray[np.float32]]:
    vectors: dict[str, npt.NDArray[np.float32]] = {"PAD": concept_vector("PAD")}
    for size in range(1, max_size + 1):
        for text, start in zip(layer(lines, size), range(len(lines)), strict=False):
            if text == "PAD":
                continue
            joined = sum(
                (sentence_vector(s) for s in lines[start - size + 1 : start + 1]),
                start=np.zeros(DIM, dtype=np.float32),
            )
            vectors[text] = joined if size == 1 else joined + merge_noise(text)
    return vectors


def build_embedder(source: list[str], target: list[str]) -> PrecomputedEmbeddings:
    """Embeddings where sentences mentioning the same concept tokens get identical vectors.

    A target sentence "c5 c6" therefore matches the overlap of source sentences 5 and 6,
    so the real aligner sees a clean parallel text without any model.
    """
    vectors = {**overlap_vectors(source, MAX_SIZE), **overlap_vectors(target, MAX_SIZE)}
    needed = vecalign_overlaps(source, target, MAX_SIZE)
    return PrecomputedEmbeddings({text: vectors[text] for text in needed})


@pytest.fixture
def make_embedder() -> EmbedderFactory:
    return build_embedder


@pytest.fixture
def epub_kit() -> EpubKit:
    return EpubKit(make_epub=make_epub, page=page, ncx=ncx, nav=nav)
