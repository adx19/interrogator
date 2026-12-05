"use client";

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  type ThemeChoice,
  THEME_KEY,
  parseTheme,
  resolveTheme,
} from "../lib/theme";

type ThemeContext = {
  theme: ThemeChoice;
  setTheme: (choice: ThemeChoice) => void;
};

const Context = createContext<ThemeContext>({
  theme: "system",
  setTheme: () => undefined,
});

const DARK_QUERY = "(prefers-color-scheme: dark)";

function apply(choice: ThemeChoice) {
  const dark = window.matchMedia(DARK_QUERY).matches;
  document.documentElement.dataset.theme = resolveTheme(choice, dark);
}

/** Holds the Light, Dark or System choice and keeps the page's data-theme in step with it. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeChoice>("system");

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(THEME_KEY);
    } catch {
      // storage blocked: stay on system
    }
    setThemeState(parseTheme(saved));
  }, []);

  useEffect(() => {
    apply(theme);
    if (theme !== "system") return;
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => apply("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme]);

  const setTheme = useCallback((choice: ThemeChoice) => {
    try {
      localStorage.setItem(THEME_KEY, choice);
    } catch {
      // storage blocked: the choice still applies for this visit
    }
    setThemeState(choice);
  }, []);

  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useTheme() {
  return useContext(Context);
}
