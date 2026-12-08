"use client";

import { useStore } from "./store";
import { en } from "./locales/en";
import { bn } from "./locales/bn";

/**
 * Lightweight bilingual UI (English / বাংলা).
 * Language lives in the Zustand store, persists to localStorage ("td-lang")
 * and defaults to Bangla. Game feed lines come from the server and are not
 * translated here — this dictionary covers UI chrome and game controls.
 * The dictionaries themselves live in ./locales/en.js and ./locales/bn.js
 * and must stay in exact key parity.
 */
export const STRINGS = { en, bn };

/** t(key, vars) bound to the current store language. Re-renders on change. */
export function useT() {
  const lang = useStore((s) => s.lang);
  return (key, vars) => {
    let out = (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        out = out.split(`{${k}}`).join(String(v));
      }
    }
    return out;
  };
}
