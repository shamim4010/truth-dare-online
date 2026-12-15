"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FiEye, FiEyeOff, FiUser } from "react-icons/fi";
import { api, API_URL } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { LangToggle } from "@/components/Navbar";
import { LogoMark } from "@/components/Logo";
import MaintenanceNotice from "@/components/MaintenanceNotice";
import { showMaintenancePopup, useMaintenance } from "@/lib/publicSettings";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-muted">…</div>}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const setSession = useStore((s) => s.setSession);
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const t = useT();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [guestName, setGuestName] = useState("");
  const { locked } = useMaintenance();

  useEffect(() => {
    // Google OAuth returns the short-lived app session in the URL fragment,
    // which is not sent in HTTP Referer headers or server access logs.
    const fragmentParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const token = fragmentParams.get("token") || params.get("token"); // query fallback for older deployments
    if (token) {
      window.history.replaceState({}, "", window.location.pathname);
      (async () => {
        try {
          const data = await api("/api/auth/me", { token });
          setSession(token, data.user);
          router.replace("/");
        } catch {
          toast("Google login failed.", "error");
        }
      })();
    }
  }, [params, router, setSession, toast]);

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  // Google sign-up bounced here during maintenance (new accounts are
  // closed; existing accounts can still log in below).
  useEffect(() => {
    if (params.get("maintenance") === "1") toast(t("maint.registerClosed"), "error");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  useEffect(() => {
    fetch(`${API_URL}/api/auth/google/status`)
      .then((r) => r.json())
      .then((d) => setGoogleEnabled(Boolean(d.enabled)))
      .catch(() => {});
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const data = await api("/api/auth/login", {
        method: "POST",
        body: { identifier: identifier.trim(), password },
      });
      setSession(data.token, data.user);
      toast(`Welcome back, ${data.user.username}!`, "success");
      router.push("/");
    } catch (err) {
      toast(err.code === "INVALID_CREDENTIALS" ? t("auth.invalidCredentials") : err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const guest = async () => {
    if (locked) { showMaintenancePopup(); return; }
    setBusy(true);
    try {
      const data = await api("/api/auth/guest", {
        method: "POST",
        body: { username: guestName.trim() || undefined },
      });
      setSession(data.token, data.user);
      toast(`Playing as guest ${data.user.username}`, "success");
      router.push("/");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-center mx-auto max-w-md py-7 sm:py-12">
      <div className="auth-shell p-6 sm:p-8">
        <div className="mb-4 flex justify-center"><LogoMark size={48} /></div>
        <h1 className="text-center text-3xl font-extrabold text-paper">
          TRUTH <span className="text-primary">&amp;</span> DARE
        </h1>
        <p className="mt-2 text-center text-sm text-muted">{t("auth.loginTagline")}</p>
        <div className="mt-3 flex justify-center"><LangToggle /></div>
        <div className="mt-5"><MaintenanceNotice /></div>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label className="label" htmlFor="identifier">{t("auth.emailOrUsername")}</label>
            <input id="identifier" type="text" required autoComplete="username" className="input" value={identifier}
              onChange={(e) => setIdentifier(e.target.value)} placeholder={t("auth.emailOrUsernamePlaceholder")} />
          </div>
          <div>
            <label className="label" htmlFor="password">{t("auth.password")}</label>
            <div className="relative">
              <input id="password" type={showPw ? "text" : "password"} required className="input pr-11"
                value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
              <button type="button" onClick={() => setShowPw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-label="Toggle password visibility">
                {showPw ? <FiEyeOff /> : <FiEye />}
              </button>
            </div>
            {(
              <div className="mt-1.5 text-right">
                <Link href="/forgot-password" className="text-xs font-semibold text-primary hover:underline">
                  {t("auth.forgotLink")}
                </Link>
              </div>
            )}
          </div>
          <button type="submit" disabled={busy} className="btn-primary w-full">{t("auth.loginBtn")}</button>
        </form>

        {googleEnabled ? (
          <a href={`${API_URL}/api/auth/google`} className="btn-ghost mt-3 w-full">
            {t("auth.google")}
          </a>
        ) : (
          <p className="mt-3 text-center text-xs text-muted">
            {t("auth.googleDisabled")}
          </p>
        )}

        {(
          <>
        <div className="my-5 flex items-center gap-3 text-xs text-muted">
          <span className="h-px flex-1 bg-white/10" /> {t("auth.orPlay")} <span className="h-px flex-1 bg-white/10" />
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <FiUser className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input pl-9" placeholder={t("auth.guestName")} maxLength={24}
              value={guestName} onChange={(e) => setGuestName(e.target.value)} />
          </div>
          <button onClick={guest} disabled={busy} className="btn-secondary">{t("auth.guestBtn")}</button>
        </div>

        <p className="mt-6 text-center text-sm text-muted">
          {t("auth.newHere")}{" "}
          <Link href="/register" className="font-semibold text-primary hover:underline">{t("auth.createAccountLink")}</Link>
        </p>
          </>
        )}
      </div>
    </div>
  );
}
