import { describe, expect, it } from "vitest";
import { buildDictionaries } from "./dictionaries";
import type { Dictionaries, StressEngine, StressModels } from "./models";
import { pickStressPosition, stressSentence, stressText } from "./pipeline";
import { plusToAcute } from "./postprocess";
import type { Entity } from "./wordPieces";

const ACUTE = "́";
const PRIMARY_ID = 1;

const DICTIONARIES: Dictionaries = buildDictionaries({
  accents: {
    видели: "в+идели",
    вчера: "вчер+а",
    слово: "сл+ово",
    уже: "уж+е",
    её: "е+ё",
    все: "вс+е",
    всё: "вс+ё",
    горе: "гор+е",
  },
  omographs: { замок: ["з+амок", "зам+ок"] },
  yoWords: { ее: "её", звезды: "звёзды" },
  yoHomographs: { все: "всё" },
});

class FakeModels implements StressModels {
  readonly maxWordLength = 58;
  readonly accentPrimaryId = PRIMARY_ID;
  readonly omographCalls: string[] = [];
  private readonly yoWordsAt: ReadonlySet<string>;
  private readonly stressIndex: number | null;

  constructor(yoWordsAt: readonly string[] = [], stressIndex: number | null = null) {
    this.yoWordsAt = new Set(yoWordsAt);
    this.stressIndex = stressIndex;
  }

  async yoEntities(text: string): Promise<Entity[]> {
    return [...text.matchAll(/\S+/g)].map((m) => ({
      entity: this.yoWordsAt.has(m[0]) ? "YO" : "NO_YO",
      start: m.index ?? 0,
      end: (m.index ?? 0) + m[0].length,
    }));
  }

  async omographScores(
    texts: readonly string[],
    hypotheses: readonly string[],
  ): Promise<number[]> {
    this.omographCalls.push(...texts);
    return texts.map((text, i) => {
      const wantsFirst = text.trimStart().startsWith("<w>");
      const isFirst = hypotheses[i] === "з+амок";
      return wantsFirst === isFirst ? 0.9 : 0.1;
    });
  }

  async accentProbabilities(word: string): Promise<number[][]> {
    return [...word].map((_, i) =>
      i === this.stressIndex ? [0.05, 0.9, 0.05] : [0.9, 0.05, 0.05],
    );
  }
}

function engine(models: FakeModels = new FakeModels()): StressEngine {
  return { dictionaries: DICTIONARIES, models };
}

describe("stressSentence", () => {
  it("takes stress from the dictionary and ignores one-vowel words", async () => {
    expect(await stressSentence("Мы видели вчера.", engine())).toBe("Мы в+идели вчер+а.");
  });

  it("restores yo from the word list before the dictionary lookup", async () => {
    expect(await stressSentence("Мы ее видели", engine())).toBe("Мы е+ё в+идели");
  });

  it("uses the yo model only for homographs, and keeps the case", async () => {
    const without = await stressSentence("Все ушли", engine(new FakeModels()));
    expect(without).toBe("Вс+е ушли");
    const withYo = await stressSentence("Все ушли", engine(new FakeModels(["все"])));
    expect(withYo).toBe("Вс+ё ушли");
  });

  it("picks the homograph reading with the best score", async () => {
    const models = new FakeModels();
    const sentence = "Замок стоял на горе, а на двери висел замок.";
    const result = await stressSentence(sentence, engine(models));
    expect(result).toBe("З+амок стоял на гор+е, а на двери висел зам+ок.");
    expect(models.omographCalls).toHaveLength(4);
    expect(models.omographCalls[0]).toBe(
      "<w>замок</w>  стоял на горе, а на двери висел замок.",
    );
    expect(models.omographCalls[2]).toBe(
      "Замок стоял на горе, а на двери висел <w>замок</w>.",
    );
  });

  it("falls back to the accent model for words that are not in the dictionary", async () => {
    expect(await stressSentence("Привет", engine(new FakeModels([], 4)))).toBe("Прив+ет");
    expect(await stressSentence("Привет", engine(new FakeModels([], null)))).toBe("Привет");
  });

  it("does not ask the accent model about words with a single vowel", async () => {
    expect(await stressSentence("Кот", engine(new FakeModels([], 1)))).toBe("Кот");
  });

  it("leaves words alone whose original text already has a stress mark", async () => {
    const input = `Слово заме${ACUTE}чено уже.`;
    const expected = `Сл+ово заме${ACUTE}чено уж+е.`;
    expect(await stressSentence(input, engine(new FakeModels([], 3)))).toBe(expected);
  });

  it("keeps the case of ALL-CAPS words", async () => {
    expect(await stressSentence("ВСЕ СЛОВО", engine())).toBe("ВС+Е СЛ+ОВО");
  });

  it("returns text without words unchanged", async () => {
    expect(await stressSentence("!!! ...", engine())).toBe("!!! ...");
    expect(await stressSentence("", engine())).toBe("");
  });

  it("keeps spacing and characters the models do not know", async () => {
    const result = await stressSentence("Цена  25% и   видели...", engine());
    expect(result).toBe("Цена  25% и   в+идели...");
  });
});

describe("stressText", () => {
  it("processes every sentence and keeps the text between them", async () => {
    const text = "Мы видели вчера.  Слово уже!\n";
    expect(await stressText(text, engine())).toBe("Мы в+идели вчер+а.  Сл+ово уж+е!\n");
  });

  it("converts to the display format with an acute accent after the vowel", async () => {
    const stressed = await stressText("Мы видели вчера.", engine());
    expect(plusToAcute(stressed)).toBe(`Мы ви${ACUTE}дели вчера${ACUTE}.`);
  });
});

describe("pickStressPosition", () => {
  const rows = [
    [0.9, 0.05, 0.05],
    [0.2, 0.6, 0.2],
    [0.1, 0.8, 0.1],
    [0.1, 0.5, 0.4],
  ];

  it("takes the most confident primary-stress character", () => {
    expect(pickStressPosition(rows, 4, PRIMARY_ID)).toBe(2);
  });

  it("ignores rows below the threshold or not labelled primary", () => {
    expect(pickStressPosition([[0.4, 0.45, 0.15]], 1, PRIMARY_ID)).toBeNull();
    expect(pickStressPosition([[0.1, 0.3, 0.6]], 1, PRIMARY_ID)).toBeNull();
  });

  it("only looks at the letters of the word", () => {
    expect(pickStressPosition(rows, 2, PRIMARY_ID)).toBe(1);
  });

  it("prefers the later character on equal confidence", () => {
    const tie = [
      [0.1, 0.8, 0.1],
      [0.1, 0.8, 0.1],
    ];
    expect(pickStressPosition(tie, 2, PRIMARY_ID)).toBe(1);
  });
});
