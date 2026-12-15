import { fixCapital, transferStress } from "./postprocess";
import {
  type Token,
  analyze,
  isCapsWord,
  isClean,
  isWord,
  joinForModel,
  splitBySentences,
} from "./preprocess";
import type { StressEngine } from "./models";
import { labelAt } from "./wordPieces";

const VOWELS = new Set("аеёиоуыэюяАЕЁИОУЫЭЮЯ");
const ACCENT_THRESHOLD = 0.55;
const SPACE_BEFORE_PUNCTUATION = /\s+(?=[,.?!:;…])/g;
const YO_LABEL = "YO";
const NO_YO_LABEL = "NO_YO";

type Words = Map<number, string>;

interface Sentence {
  text: string;
  model: string;
  tokens: readonly Token[];
}

function countVowels(word: string): number {
  return [...word].filter((char) => VOWELS.has(char)).length;
}

async function applyYo(
  sentence: Sentence,
  words: Words,
  { dictionaries, models }: StressEngine,
): Promise<void> {
  const lowerModel = sentence.model.toLowerCase();
  const entities = lowerModel.includes("е") ? await models.yoEntities(lowerModel) : null;
  for (const [i] of words) {
    const token = sentence.tokens[i];
    const lower = token.text.toLowerCase();
    let word = fixCapital(token.text, dictionaries.yoWords.get(lower) ?? token.text);
    const homograph = dictionaries.yoHomographs.get(lower);
    if (
      entities !== null &&
      homograph !== undefined &&
      labelAt(entities, token.start, NO_YO_LABEL) === YO_LABEL
    ) {
      word = fixCapital(token.text, homograph);
    }
    words.set(i, word);
  }
}

function omographContext(sentence: Sentence, words: Words): string[] {
  return sentence.tokens.map((token, i) => {
    const word = words.get(i) ?? token.text;
    return isCapsWord(token.text) ? word.toLowerCase() : word;
  });
}

function pickBest(
  scores: readonly number[],
  hypotheses: readonly string[],
  groupSizes: readonly number[],
): string[] {
  const chosen: string[] = [];
  let start = 0;
  for (const size of groupSizes) {
    let best = start;
    for (let i = start + 1; i < start + size; i += 1) {
      if (scores[i] > scores[best]) best = i;
    }
    chosen.push(hypotheses[best]);
    start += size;
  }
  return chosen;
}

async function applyOmographs(
  sentence: Sentence,
  words: Words,
  { dictionaries, models }: StressEngine,
): Promise<void> {
  const found: [number, readonly string[]][] = [];
  for (const [i, word] of words) {
    const variants = dictionaries.omographs.get(word.toLowerCase());
    if (variants !== undefined && variants.length > 0) found.push([i, variants]);
  }
  if (found.length === 0) return;
  const context = omographContext(sentence, words);
  const texts: string[] = [];
  const hypotheses: string[] = [];
  for (const [i, variants] of found) {
    const marked = [...context];
    marked[i] = ` <w>${marked[i].toLowerCase()}</w> `;
    const text = joinForModel(marked).replace(SPACE_BEFORE_PUNCTUATION, "");
    for (const variant of variants) {
      texts.push(text);
      hypotheses.push(variant);
    }
  }
  const scores = await models.omographScores(texts, hypotheses);
  const chosen = pickBest(
    scores,
    hypotheses,
    found.map(([, variants]) => variants.length),
  );
  found.forEach(([i], k) => {
    words.set(i, transferStress(words.get(i) ?? "", chosen[k]));
  });
}

export function pickStressPosition(
  probabilities: readonly (readonly number[])[],
  wordLength: number,
  primaryId: number,
): number | null {
  let best: { probability: number; index: number } | null = null;
  const limit = Math.min(wordLength, probabilities.length);
  for (let index = 0; index < limit; index += 1) {
    const row = probabilities[index];
    const top = row.indexOf(Math.max(...row));
    const probability = row[primaryId];
    if (top !== primaryId || probability < ACCENT_THRESHOLD) continue;
    const better =
      best === null ||
      probability > best.probability ||
      (probability === best.probability && index > best.index);
    if (better) best = { probability, index };
  }
  return best === null ? null : best.index;
}

async function putAccent(word: string, { models }: StressEngine): Promise<string> {
  if (word.length > models.maxWordLength) return word;
  const rows = await models.accentProbabilities(word);
  const position = pickStressPosition(rows, word.length, models.accentPrimaryId);
  return position === null ? word : `${word.slice(0, position)}+${word.slice(position)}`;
}

async function applyAccents(words: Words, engine: StressEngine): Promise<void> {
  for (const [i, word] of words) {
    if (word.includes("+")) continue;
    const stressed = engine.dictionaries.accents.get(word.toLowerCase());
    if (stressed !== undefined) {
      words.set(i, transferStress(word, stressed));
    } else if (countVowels(word) > 1) {
      words.set(i, await putAccent(word, engine));
    }
  }
}

function reassemble(sentence: Sentence, words: Words): string {
  const parts: string[] = [];
  let position = 0;
  const ordered = [...words].sort(([a], [b]) => a - b);
  for (const [i, word] of ordered) {
    const token = sentence.tokens[i];
    parts.push(sentence.text.slice(position, token.origStart), word);
    position = token.origEnd;
  }
  parts.push(sentence.text.slice(position));
  return parts.join("");
}

export async function stressSentence(
  text: string,
  engine: StressEngine,
): Promise<string> {
  const { model, tokens } = analyze(text);
  const sentence: Sentence = { text, model, tokens };
  const words: Words = new Map();
  tokens.forEach((token, i) => {
    if (isWord(token) && isClean(token)) words.set(i, token.text);
  });
  if (words.size === 0) return text;
  await applyYo(sentence, words, engine);
  await applyOmographs(sentence, words, engine);
  await applyAccents(words, engine);
  return reassemble(sentence, words);
}

export async function stressText(text: string, engine: StressEngine): Promise<string> {
  const parts: string[] = [];
  for (const chunk of splitBySentences(text)) {
    parts.push(await stressSentence(chunk, engine));
  }
  return parts.join("");
}
