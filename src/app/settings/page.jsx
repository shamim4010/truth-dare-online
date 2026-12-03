"use client";

import { useEffect, useState } from "react";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

function SettingsView() {
  const user = useStore((s) => s.user);
  const logout = useStore((s) => s.logout);
  const toast = useStore((s) => s.toast);
  const [settings, setSettings] = useState({ notifications: true, sound: true, language: "en" });
  const [blocked, setBlocked] = useState([]);
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api("/api/users/me/profile")
      .then((d) => { if (d.profile?.settings) setSettings(d.profile.settings); })
      .catch(() => {});
    api("/api/users/me/blocks")
      .then((d) => setBlocked(d.blocked || []))
      .catch(() => {});
  }, []);

  const saveSettings = async () => {
    setSaving(true);
    try {
      await api("/api/users/me/profile", { method: "PATCH", body: { settings } });
      toast("Settings saved.", "success");
    } catch (e) { toast(e.message, "error"); } finally { setSaving(false); }
  };

  const changePassword = async () => {
    try {
      await api("/api/auth/reset-password", { method: "POST", body: { password, currentPassword } });
      toast("Password updated.", "success");
      setPassword("");
      setCurrentPassword("");
    } catch (e) { toast(e.message, "error"); }
  };

  const forgot = async () => {
    try {
      const d = await api("/api/auth/forgot-password", { method: "POST", body: { email: forgotEmail } });
      toast(d.resetToken ? `Dev reset token: ${d.resetToken.slice(0, 24)}…` : d.message, d.resetToken ? "info" : "success");
    } catch (e) { toast(e.message, "error"); }
  };

  const unblock = async (userId) => {
    try {
      await api("/api/users/unblock", { method: "POST", body: { userId } });
      setBlocked((b) => b.filter((x) => x.id !== userId));
    } catch (e) { toast(e.message, "error"); }
  };

  return (
    <div className="space-y-4">
      <div className="card p-6">
        <h2 className="font-bold">Preferences</h2>
        <div className="mt-4 space-y-3">
          <label className="flex items-center justify-between text-sm">
            Notifications
            <input type="checkbox" className="h-4 w-4 accent-violet-500"
              checked={settings.notifications}
              onChange={(e) => setSettings((s) => ({ ...s, notifications: e.target.checked }))} />
          </label>
          <label className="flex items-center justify-between text-sm">
            Sound effects
            <input type="checkbox" className="h-4 w-4 accent-violet-500"
              checked={settings.sound}
              onChange={(e) => setSettings((s) => ({ ...s, sound: e.target.checked }))} />
          </label>
          <div className="flex items-center justify-between text-sm">
            <span>Interface language</span>
            <select className="input w-40" value={settings.language}
              onChange={(e) => setSettings((s) => ({ ...s, language: e.target.value }))}>
              <option value="en">English</option>
              <option value="bn">বাংলা</option>
              <option value="mixed">Mixed</option>
            </select>
          </div>
        </div>
        <button onClick={saveSettings} disabled={saving} className="btn-primary mt-4">Save Preferences</button>
      </div>

      {!user.isGuest && (
        <div className="card p-6">
          <h2 className="font-bold">Change password</h2>
          <div className="mt-3 space-y-2">
            {user.hasPassword && (
              <input type="password" className="input" placeholder="Current password" value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)} />
            )}
            <div className="flex gap-2">
              <input type="password" className="input" placeholder="New password (min 8)" value={password}
                onChange={(e) => setPassword(e.target.value)} />
              <button className="btn-secondary shrink-0" disabled={password.length < 8 || (Boolean(user.hasPassword) && !currentPassword)} onClick={changePassword}>Update</button>
            </div>
          </div>
          <div className="mt-5 border-t border-white/5 pt-4">
            <p className="text-sm font-semibold">Forgot password</p>
            <div className="mt-2 flex gap-2">
              <input type="email" className="input" placeholder="Your account email" value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)} />
              <button className="btn-ghost shrink-0" onClick={forgot}>Send Reset</button>
            </div>
            <p className="mt-1 text-xs text-muted">In production the reset link is emailed; in development a token is returned directly.</p>
          </div>
        </div>
      )}

      <div className="card p-6">
        <h2 className="font-bold">Blocked users</h2>
        {blocked.length === 0 && <p className="mt-2 text-sm text-muted">You have not blocked anyone.</p>}
        <div className="mt-3 space-y-2">
          {blocked.map((b) => (
            <div key={b.id} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2">
              <Avatar user={b} size={30} />
              <span className="text-sm font-medium">{b.username}</span>
              <button className="btn-ghost ml-auto px-3 py-1 text-xs" onClick={() => unblock(b.id)}>Unblock</button>
            </div>
          ))}
        </div>
      </div>

      <div className="card p-6">
        <h2 className="font-bold">Session</h2>
        <p className="mt-1 text-sm text-muted">Signed in as {user.username}{user.isGuest ? " (guest)" : ""}.</p>
        <button onClick={logout} className="btn-accent mt-3">Log Out</button>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-5 text-2xl font-extrabold">Settings</h1>
        <SettingsView />
      </div>
    </AuthGuard>
  );
}
