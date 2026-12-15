"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FiEye, FiEyeOff } from "react-icons/fi";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { LangToggle } from "@/components/Navbar";
import { LogoMark } from "@/components/Logo";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-muted">…</div>}>
      <ResetForm />
    </Suspense>
  );
}

function ResetForm() {
  const params = useSearchParams();
  const toast = useStore((s) => s.toast);
  const t = useT();
  const token = params.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [invalid, setInvalid] = useState(!token);

  const submit = async (e) => {
    e.preventDefault();
    if (password !== confirm) {
      toast(t("auth.passwordMismatch"), "error");
      return;
    }
    setBusy(true);
    try {
      await api("/api/auth/reset-password", {
        method: "POST",
        body: { token, password },
      });
      setDone(true);
    } catch (err) {
      if (err.code === "RESET_TOKEN_INVALID") setInvalid(true);
      else toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-center mx-auto max-w-md py-7 sm:py-12">
      <div className="auth-shell p-6 sm:p-8">
        <div className="mb-4 flex justify-center"><LogoMark size={48} /></div>
        <div className="mt-3 flex justify-center"><LangToggle /></div>

        {done ? (
          <div className="mt-6 text-center">
            <h1 className="text-2xl font-extrabold text-paper">{t("auth.resetSuccessTitle")}</h1>
            <p className="mt-2 text-sm text-muted">{t("auth.resetSuccessBody")}</p>
            <Link href="/login" className="btn-primary mt-6 w-full">{t("auth.loginLink")}</Link>
          </div>
        ) : invalid ? (
          <div className="mt-6 text-center">
            <h1 className="text-2xl font-extrabold text-paper">{t("auth.resetInvalidTitle")}</h1>
            <p className="mt-2 text-sm text-muted">{t("auth.resetInvalidBody")}</p>
            <Link href="/forgot-password" className="btn-primary mt-6 w-full">{t("auth.resetRequestNew")}</Link>
            <p className="mt-4 text-sm text-muted">
              <Link href="/login" className="font-semibold text-primary hover:underline">{t("auth.backToLogin")}</Link>
            </p>
          </div>
        ) : (
          <>
            <h1 className="mt-2 text-center text-2xl font-extrabold text-paper">{t("auth.resetTitle")}</h1>
            <p className="mt-2 text-center text-sm text-muted">{t("auth.resetBody")}</p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <div>
                <label className="label" htmlFor="password">{t("auth.passwordMin")}</label>
                <div className="relative">
                  <input id="password" type={showPw ? "text" : "password"} required minLength={8} className="input pr-11"
                    value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
                  <button type="button" onClick={() => setShowPw((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-label="Toggle password visibility">
                    {showPw ? <FiEyeOff /> : <FiEye />}
                  </button>
                </div>
              </div>
              <div>
                <label className="label" htmlFor="confirm">{t("auth.confirmPassword")}</label>
                <input id="confirm" type={showPw ? "text" : "password"} required minLength={8} className="input"
                  value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="••••••••" />
              </div>
              <button type="submit" disabled={busy} className="btn-primary w-full">{t("auth.resetSubmit")}</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
