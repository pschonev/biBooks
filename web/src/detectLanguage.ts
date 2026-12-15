import { FRANC_CODES } from "./languages";

const FRANC_ONLY = Object.keys(FRANC_CODES);

export async function detectLanguage(text: string): Promise<string> {
  const { franc } = await import("franc");
  return FRANC_CODES[franc(text, { only: FRANC_ONLY })] ?? "";
}
