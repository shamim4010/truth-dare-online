import { create } from "zustand";
import { api, setToken } from "./api";

let toastId = 0;

export const useStore = create((set, get) => ({
  user: null,
  authLoading: true,
  toasts: [],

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
