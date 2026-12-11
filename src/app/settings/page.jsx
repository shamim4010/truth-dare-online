"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FiArrowLeft } from "react-icons/fi";
import { useT } from "@/lib/i18n";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import CustomSelect from "@/components/CustomSelect";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import MaintenanceNotice from "@/components/MaintenanceNotice";
import { showMaintenancePopup, useMaintenance } from "@/lib/publicSettings";

function SettingsView() {
  const t = useT();
  const user = useStore((s) => s.user);
  const logout = useStore((s) => s.logout);
  const toast = useStore((s) => s.toast);
  const [settings, setSettings] = useState({ notifications: true, sound: true, language: "en" });
  const [blocked, setBlocked] = useState([]);
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const { locked } = useMaintenance();

  useEffect(() => {
    api("/api/users/me/profile")
      .then((d) => { if (d.profile?.settings) setSettings(d.profile.settings); })
      // Not silent: if this fails the toggles show defaults, and saving
      // them would overwrite the stored settings — the user must know.
      .catch((e) => toast(e.message, "error"));
    api("/api/users/me/blocks")
      .then((d) => setBlocked(d.blocked || []))
      .catch((e) => toast(e.message, "error"));
  }, [toast]);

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
      toast(d.message, "success");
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
      <MaintenanceNotice />
      <ExperienceCard />
      <div className="card p-5 sm:p-6">
        <h2 className="font-bold text-white">Notifications &amp; Language</h2>
        <div className="mt-2 divide-y divide-purple-400/15">
          <Toggle checked={settings.notifications}
            onChange={(v) => setSettings((s) => ({ ...s, notifications: v }))}
            label={t("set.notifications")} />
          <Toggle checked={settings.sound}
            onChange={(v) => setSettings((s) => ({ ...s, sound: v }))}
            label={t("set.sound")} />
          <div className="pref-row">
            <span className="font-semibold text-white">Interface language</span>
            <div className="w-40">
              <CustomSelect value={settings.language}
                onChange={(v) => setSettings((s) => ({ ...s, language: v }))}
                options={[
                  { value: "en", label: "English" },
                  { value: "bn", label: "বাংলা" },
                  { value: "mixed", label: "Mixed" },
                ]} />
            </div>
          </div>
        </div>
        <button onClick={() => { if (locked) { showMaintenancePopup(); return; } saveSettings(); }} disabled={saving} className="btn-primary mt-4 w-full sm:w-auto">Save Preferences</button>
      </div>

      {!user.isGuest && (
        <div className="card p-5 sm:p-6">
          <h2 className="font-bold text-white">Change password</h2>
          <div className="mt-3 space-y-2">
            {user.hasPassword && (
              <input type="password" className="input" placeholder="Current password" value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)} />
            )}
            <div className="flex gap-2">
              <input type="password" className="input" placeholder="New password (min 8)" value={password}
                onChange={(e) => setPassword(e.target.value)} />
              <button className="btn-secondary shrink-0" disabled={!locked && (password.length < 8 || (Boolean(user.hasPassword) && !currentPassword))} onClick={() => { if (locked) { showMaintenancePopup(); return; } changePassword(); }}>Update</button>
            </div>
          </div>
          <div className="mt-5 border-t border-white/5 pt-4">
            <p className="text-sm font-semibold text-white">Forgot password</p>
            <div className="mt-2 flex gap-2">
              <input type="email" className="input" placeholder="Your account email" value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)} />
              <button className="btn-ghost shrink-0" onClick={() => { if (locked) { showMaintenancePopup(); return; } forgot(); }}>Send Reset</button>
            </div>
            <p className="mt-1 text-xs text-muted">A single-use reset link is emailed to the account address (in development it is logged to the server console instead).</p>
          </div>
        </div>
      )}

      <div className="card p-5 sm:p-6">
        <h2 className="font-bold text-white">Blocked users</h2>
        {blocked.length === 0 && <p className="mt-2 text-sm text-muted">You have not blocked anyone.</p>}
        <div className="mt-3 space-y-2">
          {blocked.map((b) => (
            <div key={b.id} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2">
              <Avatar user={b} size={30} />
              <span className="text-sm font-medium">{b.username}</span>
              <button className="btn-ghost ml-auto px-3 py-1 text-xs" onClick={() => { if (locked) { showMaintenancePopup(); return; } unblock(b.id); }}>Unblock</button>
            </div>
          ))}
        </div>
      </div>

      <div className="card p-5 sm:p-6">
        <h2 className="font-bold text-white">About &amp; Session</h2>
        <p className="mt-1 text-xs text-muted">Version 1.0.0</p>
        <p className="mt-2 text-sm text-muted">Signed in as <strong className="text-white">{user.username}</strong>{user.isGuest ? " (guest)" : ""}.</p>
        <button onClick={logout} className="btn-accent mt-4 w-full sm:w-auto">Log Out</button>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
      className="pref-row w-full text-left transition hover:text-white">
      <span className="font-semibold text-white">{label}</span>
      <span className={`toggle-pill ${checked ? "is-on" : ""}`}>
        <span className="toggle-knob" />
      </span>
    </button>
  );
}

function ExperienceCard() {
  const t = useT();
  const { quality, sound, haptics, setPref, theme, setTheme } = useStore((s) => s);
  const options = [["high", "set.effectsHigh"], ["low", "set.effectsLow"], ["off", "set.effectsOff"]];
  const themeOptions = [["classic", "set.themeClassic"], ["midnight", "set.themeMidnight"]];
  return (
    <div className="card p-5 sm:p-6">
      <h2 className="mb-3 font-bold text-white">Game Settings</h2>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{t("set.theme")}</p>
      <div className="mb-4 grid gap-2 sm:grid-cols-2">
        {themeOptions.map(([value, key]) => (
          <button key={value} type="button" onClick={() => setTheme(value)} aria-pressed={theme === value}
            className={`pill-opt text-center ${theme === value ? "is-active" : ""}`}>
            {t(key)}
          </button>
        ))}
      </div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{t("set.effects")}</p>
      <div className="mb-4 grid gap-2 sm:grid-cols-3">
        {options.map(([value, key]) => (
          <button key={value} type="button" onClick={() => setPref("quality", value)} aria-pressed={quality === value}
            className={`pill-opt text-center ${quality === value ? "is-active" : ""}`}>
            {t(key)}
          </button>
        ))}
      </div>
      <div className="divide-y divide-purple-400/15">
        <Toggle checked={sound} onChange={(v) => setPref("sound", v)} label={t("set.sound")} />
        <Toggle checked={haptics} onChange={(v) => setPref("haptics", v)} label={t("set.haptics")} />
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const t = useT();
  return (
    <AuthGuard>
      <div className="mx-auto max-w-3xl">
        <div className="mb-5 flex items-center justify-between">
          <Link href="/" className="btn-ghost hit-44 rounded-full px-0" aria-label={t("nav.dashboard")}>
            <FiArrowLeft size={18} />
          </Link>
          <h1 className="text-xl font-extrabold text-white sm:text-2xl">Settings</h1>
          <span className="w-11" aria-hidden />
        </div>
        <SettingsView />
      </div>
    </AuthGuard>
  );
}
