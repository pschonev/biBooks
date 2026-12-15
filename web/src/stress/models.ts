import type { Entity } from "./wordPieces";

export interface StressModels {
  readonly maxWordLength: number;
  readonly accentPrimaryId: number;
  yoEntities(text: string): Promise<Entity[]>;
  omographScores(
    texts: readonly string[],
    hypotheses: readonly string[],
  ): Promise<number[]>;
  accentProbabilities(word: string): Promise<number[][]>;
}

export interface Dictionaries {
  accents: ReadonlyMap<string, string>;
  omographs: ReadonlyMap<string, readonly string[]>;
  yoWords: ReadonlyMap<string, string>;
  yoHomographs: ReadonlyMap<string, string>;
}

export interface StressEngine {
  dictionaries: Dictionaries;
  models: StressModels;
}
