const MODEL_CHAR = /[a-zA-Z0-9\sа-яА-ЯёЁ—.,!?:;"'(){}[\]«»„“”-]/;
const TOKEN = /[\p{L}\p{N}_]+|[^\p{L}\p{N}_\s]+/gu;
const WORD_START = /^[\p{L}\p{N}_]/u;
const CAPS_WORD = /^[A-ZА-ЯЁ]{2,}$/;
const SENTENCE_END = /[.!?…]+["'»”)\]]*(?=\s+(?![\p{Ll}\s]))/gu;
const JOIN_CHARS = "!\"#$%&'()*,./:;<=>?@[\\]^_`{|}-";
const LETTER = /\p{L}/u;
const UPPERCASE = /\p{Lu}/u;

export interface Token {
  text: string;
  start: number;
  end: number;
  origStart: number;
  origEnd: number;
  original: string;
}

export interface Analysis {
  model: string;
  tokens: Token[];
}

export function isWord(token: Token): boolean {
  return WORD_START.test(token.text);
}

export function isClean(token: Token): boolean {
  return token.original === token.text;
}

export function isCapsWord(text: string): boolean {
  return CAPS_WORD.test(text);
}

export function analyze(sentence: string): Analysis {
  const keep: number[] = [];
  for (let i = 0; i < sentence.length; i += 1) {
    if (MODEL_CHAR.test(sentence[i])) keep.push(i);
  }
  const model = keep.map((i) => sentence[i]).join("");
  const tokens = [...model.replaceAll(" - ", " ~ ").matchAll(TOKEN)].map((m) => {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const origStart = keep[start];
    const origEnd = keep[end - 1] + 1;
    return {
      text: m[0],
      start,
      end,
      origStart,
      origEnd,
      original: sentence.slice(origStart, origEnd),
    };
  });
  return { model, tokens };
}

export function joinForModel(words: readonly string[]): string {
  let text = words.join(" ");
  for (const char of JOIN_CHARS) {
    if (char === "-") text = text.replaceAll(" -", "-").replaceAll("- ", "-");
    text = text.replaceAll(` ${char}`, char);
  }
  return text.replaceAll("~", "-");
}

function isInitial(text: string, dot: number): boolean {
  const letter = text[dot - 1];
  if (letter === undefined || !UPPERCASE.test(letter)) return false;
  const before = text[dot - 2];
  return before === undefined || !LETTER.test(before);
}

export function splitBySentences(text: string): string[] {
  const chunks: string[] = [];
  let start = 0;
  for (const m of text.matchAll(SENTENCE_END)) {
    const at = m.index ?? 0;
    if (m[0] === "." && isInitial(text, at)) continue;
    const stop = at + m[0].length;
    chunks.push(text.slice(start, stop));
    start = stop;
  }
  const tail = text.slice(start);
  if (tail === "") return chunks;
  if (tail.trim() === "" && chunks.length > 0) {
    chunks[chunks.length - 1] += tail;
    return chunks;
  }
  chunks.push(tail);
  return chunks;
}
