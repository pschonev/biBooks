import { describe, expect, it } from "vitest";
import { fixCapital, plusToAcute, transferStress } from "./postprocess";

const ACUTE = "́";

describe("fixCapital", () => {
  it("copies letter case onto a target of the same length", () => {
    expect(fixCapital("Все", "всё")).toBe("Всё");
    expect(fixCapital("ВСЕ", "всё")).toBe("ВСЁ");
    expect(fixCapital("все", "ВСЁ")).toBe("всё");
  });

  it("returns the target when the lengths differ", () => {
    expect(fixCapital("Замок", "зам+ок")).toBe("зам+ок");
  });
});

describe("transferStress", () => {
  it("puts the plus marks into the word and keeps its letters and case", () => {
    expect(transferStress("Замок", "зам+ок")).toBe("Зам+ок");
    expect(transferStress("ЕЛИ", "+ели")).toBe("+ЕЛИ");
  });

  it("returns the stressed form when the letters differ in number", () => {
    expect(transferStress("за", "зам+ок")).toBe("зам+ок");
  });
});

describe("plusToAcute", () => {
  it("moves the mark after the vowel as a combining acute accent", () => {
    expect(plusToAcute("З+амок сто+ял")).toBe(`За${ACUTE}мок стоя${ACUTE}л`);
    expect(plusToAcute("+ЕЛИ е+ё")).toBe(`Е${ACUTE}ЛИ её${ACUTE}`);
  });

  it("leaves a plus that is not before a vowel", () => {
    expect(plusToAcute("2+2 a+b")).toBe("2+2 a+b");
  });
});
