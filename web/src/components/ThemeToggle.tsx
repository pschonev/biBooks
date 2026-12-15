import { Moon, Sun } from "lucide-react";
import { effectiveTheme, toggledTheme } from "../state/theme";
import { useMediaQuery } from "../useMediaQuery";
import { useTheme } from "../useTheme";
import { SEGMENT } from "./ui";

const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

export function ThemeToggle() {
  const [theme, choose] = useTheme();
  const systemDark = useMediaQuery(SYSTEM_DARK_QUERY);
  const next = toggledTheme(effectiveTheme(theme, systemDark));
  const label = `Switch to ${next} theme`;
  const Icon = next === "dark" ? Moon : Sun;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => choose(next)}
      className={`${SEGMENT} p-2`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
