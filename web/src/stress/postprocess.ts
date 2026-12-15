const STRESSED_VOWEL = /\+([аеёиоуыэюяАЕЁИОУЫЭЮЯ])/g;
const ACUTE = "́";

function isUpper(char: string): boolean {
  return char === char.toUpperCase() && char !== char.toLowerCase();
}

export function fixCapital(source: string, target: string): string {
  const letters = [...source];
  const targets = [...target];
  if (letters.length !== targets.length) return target;
  return targets
    .map((t, i) => (isUpper(letters[i]) ? t.toUpperCase() : t.toLowerCase()))
    .join("");
}

export function transferStress(word: string, stressed: string): string {
  const letters = [...word];
  const marked = [...stressed];
  const plain = marked.filter((ch) => ch !== "+");
  if (plain.length !== letters.length) return stressed;
  let next = 0;
  return marked.map((ch) => (ch === "+" ? "+" : letters[next++])).join("");
}

export function plusToAcute(text: string): string {
  return text.replace(STRESSED_VOWEL, `$1${ACUTE}`);
}
