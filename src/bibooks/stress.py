import re
from collections.abc import Sequence
from dataclasses import replace
from functools import cache

from tqdm import tqdm

from bibooks.domain import AlignedPair

ACUTE = "́"
STRESSED_VOWEL = re.compile(r"\+([аеёиоуыэюяАЕЁИОУЫЭЮЯ])")
INSTALL_HINT = (
    "Russian stress marks need the 'russian' extra: "
    "uv tool install 'bibooks[russian] @ git+https://github.com/pschonev/biBooks'"
)


def plus_to_acute(text: str) -> str:
    """Turn ruaccent's "+" before a stressed vowel into a combining acute accent after it."""
    return STRESSED_VOWEL.sub(lambda m: m.group(1) + ACUTE, text)


@cache
def load_accentuator():
    """Load ruaccent in tiny mode (downloads the models on first use)."""
    try:
        from ruaccent import RUAccent  # noqa: PLC0415
    except ImportError as e:
        raise ImportError(INSTALL_HINT) from e
    accentuator = RUAccent()
    accentuator.load(omograph_model_size="tiny2", use_dictionary=False, tiny_mode=True)
    return accentuator


def add_russian_stress(text: str) -> str:
    """Mark stress with combining acute accents using ruaccent."""
    return plus_to_acute(load_accentuator().process_all(text))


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
