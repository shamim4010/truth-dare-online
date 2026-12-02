"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FiEye, FiEyeOff, FiUser } from "react-icons/fi";
import { api, API_URL } from "@/lib/api";
import { useStore } from "@/lib/store";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="py-16 text-center text-muted">Loading…</div>}>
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
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [guestName, setGuestName] = useState("");

  useEffect(() => {
    // Google OAuth redirect lands here with ?token=
    const token = params.get("token");
    if (token) {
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
      const data = await api("/api/auth/login", { method: "POST", body: { email, password } });
      setSession(data.token, data.user);
      toast(`Welcome back, ${data.user.username}!`, "success");
      router.push("/");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const guest = async () => {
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
    <div className="mx-auto max-w-md py-10">
      <div className="card p-8">
        <h1 className="text-center text-3xl font-extrabold">
          <span className="bg-gradient-to-r from-primary via-accent to-secondary bg-clip-text text-transparent">
            TRUTH &amp; DARE
          </span>
        </h1>
        <p className="mt-2 text-center text-sm text-muted">Log in to play with friends in real time.</p>

        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" required className="input" value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>
          <div>
            <label className="label" htmlFor="password">Password</label>
            <div className="relative">
              <input id="password" type={showPw ? "text" : "password"} required className="input pr-11"
                value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
              <button type="button" onClick={() => setShowPw((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-label="Toggle password visibility">
                {showPw ? <FiEyeOff /> : <FiEye />}
              </button>
            </div>
          </div>
          <button type="submit" disabled={busy} className="btn-primary w-full">Log In</button>
        </form>

        {googleEnabled ? (
          <a href={`${API_URL}/api/auth/google`} className="btn-ghost mt-3 w-full">
            Continue with Google
          </a>
        ) : (
          <p className="mt-3 text-center text-xs text-muted">
            Google login is disabled on this server (no OAuth keys configured).
          </p>
        )}

        <div className="my-5 flex items-center gap-3 text-xs text-muted">
          <span className="h-px flex-1 bg-white/10" /> or play instantly <span className="h-px flex-1 bg-white/10" />
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <FiUser className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input pl-9" placeholder="Guest name (optional)" maxLength={24}
              value={guestName} onChange={(e) => setGuestName(e.target.value)} />
          </div>
          <button onClick={guest} disabled={busy} className="btn-secondary">Guest</button>
        </div>

        <p className="mt-6 text-center text-sm text-muted">
          New here?{" "}
          <Link href="/register" className="font-semibold text-primary hover:underline">Create an account</Link>
        </p>
      </div>
    </div>
  );
}
