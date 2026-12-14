from pathlib import Path

from bibooks.domain import ExtractedText
from bibooks.extract.chapters import build_extracted
from bibooks.extract.epub import read_epub
from bibooks.extract.text import Paragraph, RawBook, paragraphs_from_text


def read_txt(path: Path) -> RawBook:
    paragraphs = paragraphs_from_text(path.read_text(encoding="utf-8"))
    return RawBook(tuple(Paragraph(p) for p in paragraphs))


def extract_text(
    path: Path, language: str, *, auto_clean: bool = True
) -> ExtractedText:
    """Read a .txt or .epub file: sentences in reading order, chapter starts and metadata.

    With auto_clean, Project Gutenberg boilerplate and contents lists are removed.
    """
    suffix = path.suffix.lower()
    match suffix:
        case ".txt":
            raw = read_txt(path)
        case ".epub":
            raw = read_epub(path)
        case ".pdf":
            msg = "PDF is not supported; convert to .txt or .epub first"
            raise ValueError(msg)
        case _:
            msg = f"Unsupported file type {suffix!r} for {path}; use .txt or .epub"
            raise ValueError(msg)
    return build_extracted(raw, language, auto_clean=auto_clean)
