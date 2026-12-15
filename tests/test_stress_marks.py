from bibooks.stress import plus_to_acute

ACUTE = "́"


def test_plus_becomes_acute_after_the_vowel() -> None:
    assert plus_to_acute("З+амок сто+ял") == f"За{ACUTE}мок стоя{ACUTE}л"


def test_plus_before_yo_and_capitals() -> None:
    assert plus_to_acute("е+ё +ЕЛИ") == f"её{ACUTE} Е{ACUTE}ЛИ"


def test_plus_outside_a_vowel_stays() -> None:
    assert plus_to_acute("2+2 a+b") == "2+2 a+b"
