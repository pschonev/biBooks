import pytest

from bibooks.domain import AlignedPair
from bibooks.stress import add_russian_stress, stress_pairs

pytest.importorskip("udar")

ACUTE = "́"

pytestmark = pytest.mark.slow


def test_stress_marks_are_added_without_spacing_artifacts() -> None:
    stressed = add_russian_stress("Я ехал на перекладных из Тифлиса, (потом) «домой».")
    assert ACUTE in stressed
    assert " ," not in stressed
    assert "( " not in stressed
    assert "« " not in stressed


def test_stress_pairs_sets_display_text_only() -> None:
    pairs = [AlignedPair((0,), (0,), "Я ехал на перекладных.", "Ich reiste.", 1.0)]
    stressed = stress_pairs(pairs)
    assert stressed[0].source_text == pairs[0].source_text
    assert stressed[0].source_display is not None
    assert ACUTE in stressed[0].source_display
