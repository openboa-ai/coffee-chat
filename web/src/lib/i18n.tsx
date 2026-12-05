import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Locale } from "./prompts";

export type AppearanceMode = "light" | "dark";

interface AppContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  appearance: AppearanceMode;
  toggleAppearance: () => void;
  route: string;
  navigate: (to: string) => void;
  toast: string | null;
  showToast: (msg: string) => void;
  dismissToast: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function detectInitialLocale(): Locale {
  const param = new URLSearchParams(window.location.search).get("lang");
  if (param === "ko" || param === "en") return param;
  const saved = window.localStorage.getItem("coffee_chat_locale");
  if (saved === "ko" || saved === "en") return saved;
  return navigator.language.startsWith("ko") ? "ko" : "en";
}

function detectInitialAppearance(): AppearanceMode {
  const saved = window.localStorage.getItem("coffee_chat_appearance");
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);
  const [appearance, setAppearance] = useState<AppearanceMode>(detectInitialAppearance);
  const [route, setRoute] = useState<string>(() => window.location.pathname + window.location.search);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.lang = locale;
    window.localStorage.setItem("coffee_chat_locale", locale);
  }, [locale]);

  useEffect(() => {
    document.documentElement.dataset.appearance = appearance;
    window.localStorage.setItem("coffee_chat_appearance", appearance);
  }, [appearance]);

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname + window.location.search);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    const url = new URL(window.location.href);
    url.searchParams.set("lang", next);
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
  }, []);

  const toggleAppearance = useCallback(() => {
    setAppearance(prev => (prev === "light" ? "dark" : "light"));
  }, []);

  const navigate = useCallback((to: string) => {
    const url = new URL(to, window.location.origin);
    if (!url.searchParams.has("lang")) {
      const currentLang = new URLSearchParams(window.location.search).get("lang");
      if (currentLang) url.searchParams.set("lang", currentLang);
    }
    window.history.pushState(null, "", url.pathname + url.search + url.hash);
    setRoute(url.pathname + url.search);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const dismissToast = useCallback(() => {
    setToast(null);
  }, []);

  const value = useMemo<AppContextValue>(() => ({
    locale,
    setLocale,
    appearance,
    toggleAppearance,
    route,
    navigate,
    toast,
    showToast,
    dismissToast,
  }), [locale, setLocale, appearance, toggleAppearance, route, navigate, toast, showToast, dismissToast]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
