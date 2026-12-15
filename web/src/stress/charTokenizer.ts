const BOS = "[bos]";
const EOS = "[eos]";
const UNKNOWN = "[unk]";

export interface CharEncoding {
  inputIds: number[];
  attentionMask: number[];
  tokenTypeIds: number[];
}

export interface CharTokenizer {
  vocab: ReadonlyMap<string, number>;
}

export function parseVocab(text: string): CharTokenizer {
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return { vocab: new Map(lines.map((line, index) => [line, index])) };
}

function idOf(tokenizer: CharTokenizer, token: string): number {
  const id = tokenizer.vocab.get(token) ?? tokenizer.vocab.get(UNKNOWN);
  if (id === undefined) throw new Error(`The accent vocabulary has no ${UNKNOWN}`);
  return id;
}

export function encodeWord(tokenizer: CharTokenizer, word: string): CharEncoding {
  const chars = [...word.toLowerCase()];
  const inputIds = [
    idOf(tokenizer, BOS),
    ...chars.map((char) => idOf(tokenizer, char)),
    idOf(tokenizer, EOS),
  ];
  return {
    inputIds,
    attentionMask: inputIds.map(() => 1),
    tokenTypeIds: inputIds.map(() => 0),
  };
}
