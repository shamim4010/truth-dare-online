import { create } from "zustand";
import { api, setToken } from "./api";

let toastId = 0;

export const useStore = create((set, get) => ({
  user: null,
  authLoading: true,
  toasts: [],
  lang: "bn",

  initLang() {
    try {
      const saved = window.localStorage.getItem("td-lang");
      if (saved === "en" || saved === "bn") set({ lang: saved });
    } catch { /* storage unavailable */ }
  },

  setLang(lang) {
    if (lang !== "en" && lang !== "bn") return;
    set({ lang });
    try {
      window.localStorage.setItem("td-lang", lang);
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
    try {
      const data = await api("/api/auth/me");
      set({ user: data.user, authLoading: false });
    } catch {
      setToken("");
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
