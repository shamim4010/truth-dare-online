import { create } from "zustand";
import { api, getToken, setToken } from "./api";

let toastId = 0;

/** Themes: "classic" (the game's glass + neon look, default) and
 *  "midnight" (the landing page's charcoal + violet look). The active
 *  theme is exposed to CSS as html[data-apptheme]; the Midnight layer
 *  in globals.css is scoped under that attribute. */
export const THEMES = ["classic", "midnight"];

function applyTheme(theme) {
  try {
    document.documentElement.dataset.apptheme = theme;
  } catch { /* SSR / no document */ }
}

export const useStore = create((set, get) => ({
  user: null,
  authLoading: true,
  toasts: [],
  lang: "bn",
  sound: true,
  haptics: true,
  quality: "high", // "high" | "low" | "off" — 2D board animation level (off = short, calm spin)
  theme: "classic", // "classic" | "midnight" — see THEMES above

  initLang() {
    try {
      const saved = window.localStorage.getItem("td-lang");
      if (saved === "en" || saved === "bn") set({ lang: saved });
      const savedTheme = window.localStorage.getItem("td-theme");
      if (THEMES.includes(savedTheme)) {
        set({ theme: savedTheme });
        applyTheme(savedTheme);
      }
      const prefs = JSON.parse(window.localStorage.getItem("td-prefs") || "{}");
      const next = {};
      if (typeof prefs.sound === "boolean") next.sound = prefs.sound;
      if (typeof prefs.haptics === "boolean") next.haptics = prefs.haptics;
      if (["high", "low", "off"].includes(prefs.quality)) next.quality = prefs.quality;
      else if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) next.quality = "off";
      set(next);
    } catch { /* storage unavailable */ }
  },

  setPref(key, value) {
    if (!["sound", "haptics", "quality"].includes(key)) return;
    set({ [key]: value });
    try {
      const { sound, haptics, quality } = get();
      window.localStorage.setItem("td-prefs", JSON.stringify({ sound, haptics, quality }));
    } catch { /* storage unavailable */ }
  },

  setLang(lang) {
    if (lang !== "en" && lang !== "bn") return;
    set({ lang });
    try {
      window.localStorage.setItem("td-lang", lang);
    } catch { /* storage unavailable */ }
  },

  setTheme(theme) {
    if (!THEMES.includes(theme)) return;
    set({ theme });
    applyTheme(theme);
    try {
      window.localStorage.setItem("td-theme", theme);
    } catch { /* storage unavailable */ }
  },

  toast(message, kind = "info") {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts, { id, message, kind }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4200);
  },

  async hydrate() {
    // No stored token means there is no session to restore: resolve
    // immediately instead of waiting on a network round trip (which, on a
    // cold free-tier backend, left logged-out visitors staring at the
    // loading screen for the full wake-up time).
    if (!getToken()) {
      set({ user: null, authLoading: false });
      return;
    }
    try {
      const data = await api("/api/auth/me");
      set({ user: data.user, authLoading: false });
    } catch (err) {
      // Only a real auth rejection (401) proves the stored session is
      // dead. A TIMEOUT / NETWORK failure (status 0 — e.g. the free-tier
      // backend taking >30 s to wake from sleep) or a 5xx says nothing
      // about the token, so it is KEPT: clearing it here used to log
      // players out purely because the server was slow to wake, and the
      // next load (or a manual retry) restores the session once the
      // server answers.
      if (err && err.status === 401) setToken("");
      set({ user: null, authLoading: false });
    }
  },

  setSession(token, user) {
    setToken(token);
    set({ user });
  },

  logout() {
    setToken("");
    set({ user: null });
    const { disconnectSocket } = require("./socket");
    disconnectSocket();
  },
}));
