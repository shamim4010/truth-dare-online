"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FiCheck, FiX } from "react-icons/fi";
import { api, API_URL } from "@/lib/api";
import { useStore } from "@/lib/store";

export default function RegisterPage() {
  const router = useRouter();
  const setSession = useStore((s) => s.setSession);
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const [form, setForm] = useState({ username: "", email: "", password: "", confirm: "" });
  const [nameState, setNameState] = useState(null); // null | true | false
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (user) router.replace("/");
  }, [user, router]);

  useEffect(() => {
    const name = form.username.trim();
    if (name.length < 3) { setNameState(null); return; }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API_URL}/api/auth/check-username?username=${encodeURIComponent(name)}`);
        const data = await res.json();
        setNameState(Boolean(data.available));
      } catch { setNameState(null); }
    }, 400);
    return () => clearTimeout(t);
  }, [form.username]);

  const submit = async (e) => {
    e.preventDefault();
    if (form.password !== form.confirm) {
      toast("Passwords do not match.", "error");
      return;
    }
    setBusy(true);
    try {
      const data = await api("/api/auth/register", {
        method: "POST",
        body: { username: form.username.trim(), email: form.email.trim(), password: form.password },
      });
      setSession(data.token, data.user);
      toast(`Welcome, ${data.user.username}!`, "success");
      router.push("/");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className="mx-auto max-w-md py-10">
      <div className="card p-8">
        <h1 className="text-center text-2xl font-extrabold">Create your account</h1>
        <p className="mt-2 text-center text-sm text-muted">Join TRUTH &amp; DARE and start playing.</p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div>
            <label className="label" htmlFor="username">Username</label>
            <div className="relative">
              <input id="username" required minLength={3} maxLength={24} pattern="[a-zA-Z0-9_.\-]+"
                className="input pr-10" value={form.username} onChange={set("username")} placeholder="cool_player" />
              {nameState === true && <FiCheck className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-400" />}
              {nameState === false && <FiX className="absolute right-3 top-1/2 -translate-y-1/2 text-red-400" />}
            </div>
            {nameState === false && <p className="mt-1 text-xs text-red-400">That username is taken or invalid.</p>}
          </div>
          <div>
            <label className="label" htmlFor="email">Email</label>
            <input id="email" type="email" required className="input" value={form.email} onChange={set("email")} placeholder="you@example.com" />
          </div>
          <div>
            <label className="label" htmlFor="password">Password (min 6 characters)</label>
            <input id="password" type="password" required minLength={6} maxLength={72} className="input" value={form.password} onChange={set("password")} placeholder="••••••••" />
          </div>
          <div>
            <label className="label" htmlFor="confirm">Confirm password</label>
            <input id="confirm" type="password" required className="input" value={form.confirm} onChange={set("confirm")} placeholder="••••••••" />
          </div>
          <button type="submit" disabled={busy || nameState === false} className="btn-primary w-full">
            Create Account
          </button>
        </form>
        <p className="mt-6 text-center text-sm text-muted">
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-primary hover:underline">Log in</Link>
        </p>
      </div>
    </div>
  );
}
