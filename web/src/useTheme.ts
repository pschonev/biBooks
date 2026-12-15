import { useCallback, useState } from "react";
import { type Theme, THEME_STORAGE_KEY, DEFAULT_THEME, parseTheme } from "./state/theme";

function readStoredTheme(): Theme {
  try {
    return parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

function storeTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch (err) {
    console.warn("Could not remember the theme", err);
  }
}

function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", theme);
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(readStoredTheme);
  const choose = useCallback((next: Theme) => {
    setTheme(next);
    applyTheme(next);
    storeTheme(next);
  }, []);
  return [theme, choose];
}
