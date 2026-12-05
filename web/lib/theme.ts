export type ThemeChoice = "light" | "dark" | "system";

export const THEME_KEY = "theme";

export function parseTheme(value: string | null): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

export function resolveTheme(
  choice: ThemeChoice,
  systemDark: boolean,
): "light" | "dark" {
  if (choice === "system") return systemDark ? "dark" : "light";
  return choice;
}

/**
 * Runs in the page head before the first paint, so the right theme is set before any
 * colour is drawn. It repeats the two functions above because it runs before React.
 */
export const THEME_INIT_SCRIPT = `(function () {
  var choice = "system";
  try {
    var saved = window.localStorage.getItem("${THEME_KEY}");
    if (saved === "light" || saved === "dark") choice = saved;
  } catch (e) {}
  var dark = choice === "system" ? window.matchMedia("(prefers-color-scheme: dark)").matches : choice === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
})();`;
