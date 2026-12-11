"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { FiLogIn, FiLogOut, FiTool } from "react-icons/fi";
import { useT } from "@/lib/i18n";
import { MAINT_POPUP_EVENT, refreshPublicSettings, useMaintenance } from "@/lib/publicSettings";
import { useStore } from "@/lib/store";

/**
 * Maintenance POPUP (user orders 2026-12-11 22:29 + correction 22:31).
 *
 * 22:29: the notice is a popup, NO close option, the modal carries
 * the logout option, and while it is open nothing anywhere can be
 * clicked. 22:31 correction: "Home page ager motoi thakbe, just
 * register button a click korle maintenance pop notice show hobe" —
 * the home page stays exactly as before (no banner/popup on load);
 * the popup appears when a blocked action is clicked (Register,
 * guest play, create/join room, edit profile, ...). Directly
 * visiting /register during maintenance shows it over the form.
 *
 * While open: above navbar/tab bar/modals, no close button, no
 * backdrop-click dismiss, no Esc dismiss, background click-dead,
 * body scroll locked, focus trapped on the single action button.
 * ONLY actions: Logout when logged in (popup stays, now showing
 * Login), Login when logged out. The login page itself is never
 * covered, so the form stays usable; after login a non-admin is
 * back to the normal home, and blocked clicks pop this again.
 * Admins/super are exempt entirely. Server enforcement unchanged
 * (server/src/middleware/maintenance.js). If maintenance is switched
 * off while the popup is open, it lifts without a reload (shared
 * public-settings refresh: 30s poll + tab-visible + route change).
 */
const BLOCKED_LINK_PATHS = ["/register", "/forgot-password", "/reset-password"];

export default function MaintenancePopup() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const { locked, message } = useMaintenance();
  const user = useStore((s) => s.user);
  const authLoading = useStore((s) => s.authLoading);
  const logout = useStore((s) => s.logout);
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);
  const actionRef = useRef(null);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  const onLoginPage = pathname === "/login";
  // Explicitly opened (blocked click) shows even on /login — e.g.
  // guest play there; its Login button then just closes back to the
  // usable form. /register direct visit: popup over the form.
  const visible = locked && (open || pathname === "/register");

  // Fresh settings on every route change; arriving at /login (the
  // popup's own Login button) closes it for good.
  useEffect(() => {
    refreshPublicSettings();
    if (pathname === "/login") setOpen(false);
  }, [pathname]);

  // Maintenance switched off while open -> lift the lock.
  useEffect(() => { if (!locked) setOpen(false); }, [locked]);

  // Blocked-action buttons dispatch this event (showMaintenancePopup).
  useEffect(() => {
    const onShow = () => { if (lockedRef.current) setOpen(true); };
    window.addEventListener(MAINT_POPUP_EVENT, onShow);
    return () => window.removeEventListener(MAINT_POPUP_EVENT, onShow);
  }, []);

  // Blocked-action LINKS anywhere (Register / Sign up / Create Room
  // -> /register, forgot/reset, join/spectate -> /room/...) show the
  // popup instead of navigating. Capture phase beats Next's router.
  useEffect(() => {
    if (!locked) return undefined;
    const onClick = (e) => {
      const anchor = e.target.closest?.("a[href]");
      if (!anchor) return;
      let path = "";
      try { path = new URL(anchor.href, window.location.origin).pathname; } catch { return; }
      if (BLOCKED_LINK_PATHS.includes(path) || path.startsWith("/room/")) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(true);
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [locked]);

  // While open: app chrome click-dead, body scroll locked, focus trap.
  useEffect(() => {
    document.documentElement.classList.toggle("maint-locked", visible);
    if (!visible) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    actionRef.current?.focus();
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        // No close option — Esc does nothing.
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = panel.querySelectorAll(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) { e.preventDefault(); return; }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      } else if (!panel.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [visible, user, authLoading]);

  useEffect(() => () => document.documentElement.classList.remove("maint-locked"), []);

  if (!visible) return null;

  const doLogout = () => {
    logout();
    setOpen(true);
    // Land on home under the same popup, now showing Login.
    router.replace("/");
  };

  return (
    <div className="maint-popup-backdrop" role="presentation">
      <div
        ref={panelRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="maint-popup-title"
        aria-describedby="maint-popup-body"
        className="maint-popup-panel"
      >
        <div className="maint-popup-icon" aria-hidden>
          <FiTool />
        </div>
        <h2 id="maint-popup-title" className="maint-popup-title">{t("maint.title")}</h2>
        <p id="maint-popup-body" className="maint-popup-message">
          {message || t("maint.body")}
        </p>
        <p className="maint-popup-note">{t("maint.loginOnly")}</p>
        {!authLoading && (
          user ? (
            <button
              ref={actionRef}
              type="button"
              onClick={doLogout}
              className="btn-primary maint-popup-action"
            >
              <FiLogOut aria-hidden /> {t("nav.logout")}
            </button>
          ) : (
            <button
              ref={actionRef}
              type="button"
              onClick={() => { if (onLoginPage) { setOpen(false); return; } router.push("/login"); }}
              className="btn-primary maint-popup-action"
            >
              <FiLogIn aria-hidden /> {t("auth.loginBtn")}
            </button>
          )
        )}
      </div>
    </div>
  );
}
