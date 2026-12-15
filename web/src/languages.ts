export interface Language {
  code: string;
  name: string;
}

export const LANGUAGES: readonly Language[] = [
  { code: "ar", name: "Arabic" },
  { code: "bg", name: "Bulgarian" },
  { code: "ca", name: "Catalan" },
  { code: "zh", name: "Chinese" },
  { code: "hr", name: "Croatian" },
  { code: "cs", name: "Czech" },
  { code: "da", name: "Danish" },
  { code: "nl", name: "Dutch" },
  { code: "en", name: "English" },
  { code: "et", name: "Estonian" },
  { code: "fi", name: "Finnish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "el", name: "Greek" },
  { code: "he", name: "Hebrew" },
  { code: "hi", name: "Hindi" },
  { code: "hu", name: "Hungarian" },
  { code: "id", name: "Indonesian" },
  { code: "it", name: "Italian" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "lv", name: "Latvian" },
  { code: "lt", name: "Lithuanian" },
  { code: "ms", name: "Malay" },
  { code: "no", name: "Norwegian" },
  { code: "fa", name: "Persian" },
  { code: "pl", name: "Polish" },
  { code: "pt", name: "Portuguese" },
  { code: "ro", name: "Romanian" },
  { code: "ru", name: "Russian" },
  { code: "sr", name: "Serbian" },
  { code: "sk", name: "Slovak" },
  { code: "sl", name: "Slovenian" },
  { code: "es", name: "Spanish" },
  { code: "sv", name: "Swedish" },
  { code: "th", name: "Thai" },
  { code: "tr", name: "Turkish" },
  { code: "uk", name: "Ukrainian" },
  { code: "vi", name: "Vietnamese" },
];

export const FRANC_CODES: Readonly<Record<string, string>> = {
  arb: "ar",
  bul: "bg",
  cat: "ca",
  cmn: "zh",
  hrv: "hr",
  ces: "cs",
  dan: "da",
  nld: "nl",
  eng: "en",
  ekk: "et",
  fin: "fi",
  fra: "fr",
  deu: "de",
  ell: "el",
  heb: "he",
  hin: "hi",
  hun: "hu",
  ind: "id",
  ita: "it",
  jpn: "ja",
  kor: "ko",
  lvs: "lv",
  lit: "lt",
  zlm: "ms",
  nob: "no",
  pes: "fa",
  pol: "pl",
  por: "pt",
  ron: "ro",
  rus: "ru",
  srp: "sr",
  slk: "sk",
  slv: "sl",
  spa: "es",
  swe: "sv",
  tha: "th",
  tur: "tr",
  ukr: "uk",
  vie: "vi",
};

const EXACT_CODE = 0;
const NAME_PREFIX = 1;
const NAME_OR_CODE_PART = 2;
const NO_MATCH = 3;

export function findLanguage(code: string): Language | undefined {
  return LANGUAGES.find((language) => language.code === code);
}

export function languageLabel(code: string): string {
  const language = findLanguage(code);
  return language === undefined ? code : `${language.name} (${language.code})`;
}

export function normalizeLanguageCode(raw: string | null | undefined): string {
  const code = raw?.trim().toLowerCase().split(/[-_]/)[0] ?? "";
  return findLanguage(code) === undefined ? "" : code;
}

function rank(language: Language, query: string): number {
  const name = language.name.toLowerCase();
  if (language.code === query) return EXACT_CODE;
  if (name.startsWith(query)) return NAME_PREFIX;
  if (name.includes(query) || language.code.startsWith(query)) {
    return NAME_OR_CODE_PART;
  }
  return NO_MATCH;
}

export function searchLanguages(query: string): Language[] {
  const q = query.trim().toLowerCase();
  if (q === "") return [...LANGUAGES];
  return LANGUAGES.map((language) => ({ language, score: rank(language, q) }))
    .filter(({ score }) => score < NO_MATCH)
    .sort(
      (a, b) =>
        a.score - b.score || a.language.name.localeCompare(b.language.name),
    )
    .map(({ language }) => language);
}
