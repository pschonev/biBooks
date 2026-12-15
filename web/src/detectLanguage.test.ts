import { describe, expect, it } from "vitest";
import { detectLanguage } from "./detectLanguage";
import { FRANC_CODES, LANGUAGES } from "./languages";

const SAMPLES: Record<string, string> = {
  en: "It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness, it was the epoch of belief.",
  de: "Als Gregor Samsa eines Morgens aus unruhigen Träumen erwachte, fand er sich in seinem Bett zu einem ungeheueren Ungeziefer verwandelt.",
  fr: "Longtemps, je me suis couché de bonne heure. Parfois, à peine ma bougie éteinte, mes yeux se fermaient si vite que je n'avais pas le temps de me dire.",
  ru: "Я ехал на перекладных из Тифлиса. Вся поклажа моей тележки состояла из одного небольшого чемодана, который до половины был набит путевыми записками о Грузии. Большая часть из них, к счастию для вас, потеряна, а чемодан с остальными вещами, к счастью для меня, остался цел.",
};

describe("language codes", () => {
  it("map every supported language exactly once", () => {
    const mapped = Object.values(FRANC_CODES).sort();
    expect(mapped).toEqual(LANGUAGES.map((language) => language.code).sort());
    expect(Object.keys(FRANC_CODES)).toHaveLength(LANGUAGES.length);
  });
});

describe("detectLanguage", () => {
  it.each(Object.entries(SAMPLES))("detects %s", async (code, text) => {
    expect(await detectLanguage(text)).toBe(code);
  });

  it("returns an empty code for text it cannot classify", async () => {
    expect(await detectLanguage("12345 67890")).toBe("");
  });
});
