from collections.abc import Sequence
from dataclasses import replace

from tqdm import tqdm

from bibooks.domain import AlignedPair

SPACING_FIXES = (
    (" ,", ","),
    ("« ", "«"),
    (" »", "»"),
    ("< ", "<"),
    (" >", ">"),
    ("( ", "("),
    (" )", ")"),
)


def add_russian_stress(text: str) -> str:
    """Mark stress with combining acute accents using udar."""
    try:
        import udar  # noqa: PLC0415
    except ImportError as e:
        msg = (
            "Russian stress marks need the 'russian' extra: "
            "uv tool install 'bibooks[russian] @ git+https://github.com/pschonev/biBooks' (Python 3.12)"
        )
        raise ImportError(msg) from e
    stressed = udar.Document(text).stressed()
    for before, after in SPACING_FIXES:
        stressed = stressed.replace(before, after)
    return stressed


def stress_pairs(pairs: Sequence[AlignedPair]) -> list[AlignedPair]:
    """Return pairs with stress-marked source text in source_display."""
    return [
        replace(
            pair,
            source_display=add_russian_stress(pair.source_text)
            if pair.source_text
            else None,
        )
        for pair in tqdm(pairs, desc="Adding stress marks", unit="pair")
    ]
