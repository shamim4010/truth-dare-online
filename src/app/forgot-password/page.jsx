"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { LangToggle } from "@/components/Navbar";
import { LogoMark } from "@/components/Logo";

export default function ForgotPasswordPage() {
  const toast = useStore((s) => s.toast);
  const t = useT();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  // Set when the server answers 404 EMAIL_NOT_REGISTERED: the form stays
  // put, the input turns red, the card shakes and the inline error below
  // the input explains — instead of advancing to "Check your email".
  const [notRegistered, setNotRegistered] = useState(false);
  const [shaking, setShaking] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNotRegistered(false);
    try {
      await api("/api/auth/forgot-password", {
        method: "POST",
        body: { email: email.trim() },
      });
      setSent(true);
    } catch (err) {
      if (err.code === "EMAIL_NOT_REGISTERED") {
        setNotRegistered(true);
        setShaking(true);
        if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(200);
        setTimeout(() => setShaking(false), 450);
      } else {
        toast(err.message, "error");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-7 sm:py-12">
      <div className={`auth-shell p-6 sm:p-8 ${shaking ? "shake" : ""}`}>
        <div className="mb-4 flex justify-center"><LogoMark size={48} /></div>
        <h1 className="text-center text-2xl font-extrabold text-paper">{t("auth.forgotTitle")}</h1>
        <div className="mt-3 flex justify-center"><LangToggle /></div>

        {sent ? (
          <div className="mt-6 text-center">
            <p className="font-semibold text-paper">{t("auth.forgotSentTitle")}</p>
            <p className="mt-2 text-sm text-muted">{t("auth.forgotSentBody")}</p>
            <Link href="/login" className="btn-primary mt-6 w-full">{t("auth.backToLogin")}</Link>
          </div>
        ) : (
          <>
            <p className="mt-3 text-center text-sm text-muted">{t("auth.forgotBody")}</p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <div>
                <label className="label" htmlFor="email">{t("auth.email")}</label>
                <input id="email" type="email" required autoComplete="email"
                  className={`input ${notRegistered ? "input-error" : ""}`}
                  aria-invalid={notRegistered || undefined}
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); if (notRegistered) setNotRegistered(false); }}
                  placeholder="you@example.com" />
                {notRegistered && (
                  <p className="mt-2 text-sm font-medium text-red-400">{t("auth.emailNotRegistered")}</p>
                )}
              </div>
              <button type="submit" disabled={busy} className="btn-primary w-full">{t("auth.forgotSubmit")}</button>
            </form>
            <p className="mt-4 text-center text-xs text-muted">{t("auth.forgotGuestNote")}</p>
            <p className="mt-6 text-center text-sm text-muted">
              <Link href="/login" className="font-semibold text-primary hover:underline">{t("auth.backToLogin")}</Link>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
