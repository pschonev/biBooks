import pytest

from bibooks.domain import AlignedPair
from bibooks.stress import add_russian_stress, plus_to_acute, stress_pairs

pytest.importorskip("ruaccent")

ACUTE = "́"

pytestmark = pytest.mark.slow

CASES = [
    (
        "Замок стоял на горе, а на двери висел замок.",
        "З+амок сто+ял на гор+е, а на двер+и вис+ел зам+ок.",
    ),
    ("Он сказал - это всё, что было.", "Он сказ+ал - +это всё, что б+ыло."),
    ("Мы ее видели вчера: она шла домой.", "Мы е+ё в+идели вчер+а: он+а шла дом+ой."),
    ("Коса длинная, а косу точили.", "Кос+а дл+инная, а к+осу точ+или."),
]


@pytest.mark.parametrize(("text", "marked"), CASES)
def test_stress_marks_match_ruaccent_output(text: str, marked: str) -> None:
    assert add_russian_stress(text) == plus_to_acute(marked)


def test_original_acute_is_left_alone() -> None:
    text = "Слово с ударением заме́чено уже."
    expected = plus_to_acute("Сл+ово с удар+ением заме́чено уж+е.")
    assert add_russian_stress(text) == expected


def test_spacing_and_punctuation_are_preserved() -> None:
    text = "Я ехал на перекладных из Тифлиса, (потом) «домой»."
    stressed = add_russian_stress(text)
    assert stressed.replace(ACUTE, "") == text


def test_stress_pairs_sets_display_text_only() -> None:
    pairs = [AlignedPair((0,), (0,), "Я ехал на перекладных.", "Ich reiste.", 1.0)]
    stressed = stress_pairs(pairs)
    assert stressed[0].source_text == pairs[0].source_text
    assert stressed[0].source_display is not None
    assert ACUTE in stressed[0].source_display
