export type LanguageSource = "metadata" | "detected";

export interface LanguageChoice {
  language: string;
  source: LanguageSource | null;
}

export interface LanguageCandidates {
  touched: boolean;
  current: LanguageChoice;
  metadata: string;
  detected: string;
}

const SAMPLE_CHARS = 3000;
const SKIPPED_SENTENCES = 5;

export function chooseLanguage({
  touched,
  current,
  metadata,
  detected,
}: LanguageCandidates): LanguageChoice {
  if (touched) return current;
  if (metadata !== "") return { language: metadata, source: "metadata" };
  if (current.source !== null) return current;
  if (detected !== "") return { language: detected, source: "detected" };
  return current;
}

export function detectionSample(sentences: readonly string[]): string {
  const body =
    sentences.length > SKIPPED_SENTENCES * 2
      ? sentences.slice(SKIPPED_SENTENCES)
      : sentences;
  const text = body.join(" ");
  if (text.length <= SAMPLE_CHARS) return text;
  const start = Math.floor((text.length - SAMPLE_CHARS) / 2);
  return text.slice(start, start + SAMPLE_CHARS);
}

export function languageNote(source: LanguageSource | null): string | null {
  if (source === "detected") return "Detected from the text";
  if (source === "metadata") return "From the book's details";
  return null;
}
