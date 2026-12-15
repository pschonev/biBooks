import { describe, expect, it } from "vitest";
import { encodeWord, parseVocab } from "./charTokenizer";

const VOCAB = parseVocab("[pad]\n[unk]\n[bos]\n[eos]\nа\nб\n");

describe("char tokenizer", () => {
  it("numbers the vocabulary by line", () => {
    expect(VOCAB.vocab.get("[bos]")).toBe(2);
    expect(VOCAB.vocab.get("б")).toBe(5);
  });

  it("wraps the lowercased characters in bos and eos", () => {
    expect(encodeWord(VOCAB, "АБ")).toEqual({
      inputIds: [2, 4, 5, 3],
      attentionMask: [1, 1, 1, 1],
      tokenTypeIds: [0, 0, 0, 0],
    });
  });

  it("maps unknown characters to unk", () => {
    expect(encodeWord(VOCAB, "аж").inputIds).toEqual([2, 4, 1, 3]);
  });
});
