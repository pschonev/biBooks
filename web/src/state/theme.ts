export type Theme = "system" | "light" | "dark";
export type EffectiveTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "bibooks-theme";
export const DEFAULT_THEME: Theme = "system";

export function parseTheme(value: string | null): Theme {
  return value === "light" || value === "dark" ? value : DEFAULT_THEME;
}

export function effectiveTheme(theme: Theme, systemDark: boolean): EffectiveTheme {
  if (theme === "system") return systemDark ? "dark" : "light";
  return theme;
}

export function toggledTheme(effective: EffectiveTheme): EffectiveTheme {
  return effective === "dark" ? "light" : "dark";
}
