import { describe, expect, it } from "vitest";
import {
  type Token,
  analyze,
  isCapsWord,
  isClean,
  isWord,
  joinForModel,
  splitBySentences,
} from "./preprocess";

const ACUTE = "́";

function tokenOf(tokens: readonly Token[], text: string): Token {
  const found = tokens.find((t) => t.text === text);
  if (found === undefined) throw new Error(`No token ${text}`);
  return found;
}

describe("analyze", () => {
  it("tokenizes words and punctuation with offsets", () => {
    const { model, tokens } = analyze("Мы ее видели, да.");
    expect(model).toBe("Мы ее видели, да.");
    expect(tokens.map((t) => t.text)).toEqual(["Мы", "ее", "видели", ",", "да", "."]);
    const word = tokens[2];
    expect([word.start, word.end, word.origStart, word.origEnd]).toEqual([6, 12, 6, 12]);
    expect(tokens.filter(isWord).map((t) => t.text)).toEqual(["Мы", "ее", "видели", "да"]);
  });

  it("marks a free-standing dash as a token that is not clean", () => {
    const dash = tokenOf(analyze("Он сказал - это всё.").tokens, "~");
    expect(dash.original).toBe("-");
    expect(isClean(dash)).toBe(false);
    expect(isWord(dash)).toBe(false);
  });

  it("leaves words with a stress mark of their own unclean", () => {
    const sentence = `Слово заме${ACUTE}чено уже.`;
    const { model, tokens } = analyze(sentence);
    expect(model).toBe("Слово замечено уже.");
    const marked = tokenOf(tokens, "замечено");
    expect(marked.original).toBe(`заме${ACUTE}чено`);
    expect(isClean(marked)).toBe(false);
    expect(isClean(tokenOf(tokens, "Слово"))).toBe(true);
  });

  it("hides characters the models do not know but keeps original offsets", () => {
    const sentence = "Цена 25% и 3/4 части";
    const { model, tokens } = analyze(sentence);
    expect(model).toBe("Цена 25 и 34 части");
    const cleaned = tokens.filter((t) => isWord(t) && isClean(t)).map((t) => t.text);
    expect(cleaned).toEqual(["Цена", "25", "и", "части"]);
    const last = tokens[tokens.length - 1];
    expect(sentence.slice(last.origStart, last.origEnd)).toBe("части");
  });

  it("returns nothing for an empty sentence", () => {
    expect(analyze("")).toEqual({ model: "", tokens: [] });
  });
});

describe("isCapsWord", () => {
  it("accepts Cyrillic and Latin capitals only", () => {
    expect(isCapsWord("ВСЕ")).toBe(true);
    expect(isCapsWord("ABC")).toBe(true);
    expect(isCapsWord("Все")).toBe(false);
    expect(isCapsWord("В")).toBe(false);
    expect(isCapsWord("ВС1")).toBe(false);
  });
});

describe("joinForModel", () => {
  it("removes the spaces before punctuation and restores dashes", () => {
    expect(joinForModel(["Мы", "ее", ",", "а", "они", "?"])).toBe("Мы ее, а они?");
    expect(joinForModel(["Он", "~", "это"])).toBe("Он - это");
    expect(joinForModel(["кто", "-", "то"])).toBe("кто-то");
  });

  it("keeps the marked word spacing of the homograph model", () => {
    expect(joinForModel(["на", " <w>замок</w> ", "."])).toBe("на <w>замок</w> .");
  });
});

describe("splitBySentences", () => {
  it("splits after sentence-final punctuation and keeps every character", () => {
    const text = "Первое предложение. Второе тут! А третье?  Конец";
    const chunks = splitBySentences(text);
    expect(chunks).toEqual([
      "Первое предложение.",
      " Второе тут!",
      " А третье?",
      "  Конец",
    ]);
    expect(chunks.join("")).toBe(text);
  });

  it("does not split before a lowercase word or after an initial", () => {
    expect(splitBySentences("Он пришел в 5 ч. вечера.")).toHaveLength(1);
    expect(splitBySentences("А. С. Пушкин писал стихи.")).toHaveLength(1);
  });

  it("attaches trailing whitespace to the last chunk", () => {
    expect(splitBySentences("Раз. Два.\n")).toEqual(["Раз.", " Два.\n"]);
  });

  it("handles empty and whitespace-only text", () => {
    expect(splitBySentences("")).toEqual([]);
    expect(splitBySentences("  \n")).toEqual(["  \n"]);
  });
});
