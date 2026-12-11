"use client";

import { useCallback, useEffect, useState } from "react";
import {
  FiAward, FiFlag, FiGrid, FiLock, FiPlay, FiRotateCw, FiSearch,
  FiShield, FiTrash2, FiUsers, FiX,
} from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import CustomSelect from "@/components/CustomSelect";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { MODES } from "@/lib/modes";

const CATEGORIES = ["funny", "friendship", "personal", "relationship", "romantic", "embarrassing", "creative", "adventure", "random"];
// Report reason labels: the current behaviour-focused preset plus the
// retired keys older reports were filed under, so history renders too.
const REPORT_REASON_LABELS = {
  "bad-behaviour": "Bad behaviour",
  "abusive-language": "Abusive language",
  "chat-abuse": "Chat abuse / spam",
  cheating: "Cheating",
  abusive: "Abusive or hateful",
  "minor-safety": "Sexual content / minor safety concern",
  spam: "Spam or nonsense",
  other: "Other",
};

// Lock body scroll while an admin modal is open so the page (and the
// fixed bottom tab bar over it) cannot drift behind the dialog.
function useBodyScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [active]);
}

function CardManager({ kind }) {
  const toast = useStore((s) => s.toast);
  const base = kind === "truth" ? "/api/admin/questions" : "/api/admin/challenges";
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ textEn: "", textBn: "", category: "funny", difficulty: "easy" });

  const load = useCallback(async () => {
    try {
      const d = await api(base);
      setItems(d.items || []);
    } catch (e) { toast(e.message, "error"); }
  }, [base, toast]);

  useEffect(() => { load(); }, [load]);

  const add = async () => {
    try {
      await api(base, { method: "POST", body: form });
      setForm({ textEn: "", textBn: "", category: "funny", difficulty: "easy" });
      load();
    } catch (e) { toast(e.message, "error"); }
  };

  return (
    <div>
      <div className="card mb-4 p-4">
        <h3 className="font-bold">Add a {kind} card</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <input className="input" placeholder="English text" maxLength={300} value={form.textEn}
            onChange={(e) => setForm((f) => ({ ...f, textEn: e.target.value }))} />
          <input className="input" placeholder="বাংলা text" maxLength={300} value={form.textBn}
            onChange={(e) => setForm((f) => ({ ...f, textBn: e.target.value }))} />
          <CustomSelect value={form.category} onChange={(v) => setForm((f) => ({ ...f, category: v }))}
            options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
          <CustomSelect value={form.difficulty} onChange={(v) => setForm((f) => ({ ...f, difficulty: v }))}
            options={["easy", "medium", "hard"].map((d) => ({ value: d, label: d }))} />
        </div>
        <button className="btn-primary mt-3" disabled={form.textEn.trim().length < 3} onClick={add}>Add Card</button>
      </div>
      <p className="mb-2 text-sm text-muted">{items.length} cards (most recent first)</p>
      <div className="space-y-2">
        {items.map((c) => (
          <div key={c.id} className={`flex flex-wrap items-center gap-3 rounded-xl px-4 py-2.5 ${c.active ? "bg-white/[0.04]" : "bg-white/[0.02] opacity-50"}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{c.textEn}</p>
              <p className="truncate text-xs text-muted">{c.textBn || "—"} · {c.category} · {c.difficulty}</p>
            </div>
            <button className="btn-ghost px-3 py-1 text-xs"
              onClick={async () => {
                try { await api(`${base}/${c.id}`, { method: "PATCH", body: { active: !c.active } }); load(); }
                catch (e) { toast(e.message, "error"); }
              }}>
              {c.active ? "Disable" : "Enable"}
            </button>
            <button className="btn-ghost px-3 py-1 text-xs text-red-300"
              onClick={async () => {
                try { await api(`${base}/${c.id}`, { method: "DELETE" }); load(); }
                catch (e) { toast(e.message, "error"); }
              }}>
              Delete
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Toggle({ value, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={value} onClick={() => onChange(!value)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${value ? "bg-primary" : "bg-white/15"}`}>
      <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${value ? "left-[22px]" : "left-0.5"}`} />
    </button>
  );
}

function SettingRow({ title, desc, children }) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{title}</p>
        {desc && <p className="mt-0.5 text-xs leading-5 text-muted">{desc}</p>}
      </div>
      {children}
    </div>
  );
}

function NumberSetting({ value, min, max, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <input type="range" min={min} max={max} value={value} className="w-28 accent-violet-500"
        onChange={(e) => onChange(parseInt(e.target.value, 10))} />
      <input type="number" min={min} max={max} value={value} className="input w-16 px-2 py-1 text-center text-sm"
        onChange={(e) => {
          const n = parseInt(e.target.value, 10);
          if (!Number.isNaN(n)) onChange(Math.min(max, Math.max(min, n)));
        }} />
    </div>
  );
}

/**
 * Advanced settings tab: every control maps 1:1 to a server-enforced
 * setting (services/appSettings.js). Edits are local until Save, so a
 * half-finished change never reaches players.
 */
function SettingsManager({ tier }) {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const [form, setForm] = useState(null);
  const [defaults, setDefaults] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api("/api/admin/settings");
      setForm(d.settings);
      setDefaults(d.defaults);
    } catch (e) { toast(e.message, "error"); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  if (!form) return <p className="text-muted">Loading settings…</p>;
  const isSuper = tier === "super";
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const save = async (values) => {
    setSaving(true);
    try {
      const d = await api("/api/admin/settings", { method: "PUT", body: { settings: values } });
      setForm(d.settings);
      toast(t("adm.setSaved"), "success");
    } catch (e) { toast(e.message, "error"); }
    setSaving(false);
  };

  const toggleMode = (mode) => {
    const disabled = form.disabledModes.includes(mode)
      ? form.disabledModes.filter((m) => m !== mode)
      : [...form.disabledModes, mode];
    set("disabledModes", disabled);
  };

  const group = (titleKey, children) => (
    <div className="card p-5">
      <h3 className="font-bold">{t(titleKey)}</h3>
      <div className="divide-y divide-white/[0.06]">{children}</div>
    </div>
  );

  return (
    <div className="space-y-4">
      {group("adm.grpAccess", <>
        <SettingRow title={t("adm.maintenance")} desc={t("adm.maintenanceDesc")}>
          <Toggle value={form.maintenanceMode} onChange={(v) => set("maintenanceMode", v)} />
        </SettingRow>
        {form.maintenanceMode && (
          <SettingRow title={t("adm.maintenanceMsg")}>
            <input className="input w-full max-w-sm" maxLength={200} value={form.maintenanceMessage}
              onChange={(e) => set("maintenanceMessage", e.target.value)} />
          </SettingRow>
        )}
        <SettingRow title={t("adm.registration")} desc={t("adm.registrationDesc")}>
          <Toggle value={form.registrationOpen} onChange={(v) => set("registrationOpen", v)} />
        </SettingRow>
        <SettingRow title={t("adm.guest")} desc={t("adm.guestDesc")}>
          <Toggle value={form.guestLoginOpen} onChange={(v) => set("guestLoginOpen", v)} />
        </SettingRow>
      </>)}

      {group("adm.grpGameplay", <>
        <SettingRow title={t("adm.disabledModes")} desc={t("adm.disabledModesDesc")}>
          <div className="flex max-w-md flex-wrap gap-1.5">
            {MODES.map((m) => {
              const off = form.disabledModes.includes(m.value);
              return (
                <button key={m.value} type="button" onClick={() => toggleMode(m.value)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${off ? "bg-red-500/25 text-red-200 line-through" : "bg-white/[0.07] text-zinc-200"}`}>
                  {t(m.labelKey)}
                </button>
              );
            })}
          </div>
        </SettingRow>
        <SettingRow title={t("adm.maxCap")} desc={t("adm.maxCapDesc")}>
          <NumberSetting value={form.maxPlayersCap} min={2} max={12} onChange={(v) => set("maxPlayersCap", v)} />
        </SettingRow>
        <SettingRow title={t("adm.reconnect")} desc={t("adm.reconnectDesc")}>
          <NumberSetting value={form.reconnectGraceMinutes} min={0} max={30} onChange={(v) => set("reconnectGraceMinutes", v)} />
        </SettingRow>
        <SettingRow title={t("adm.defaultSkip")} desc={t("adm.defaultSkipDesc")}>
          <NumberSetting value={form.defaultSkipLimit} min={0} max={10} onChange={(v) => set("defaultSkipLimit", v)} />
        </SettingRow>
        <SettingRow title={t("adm.spectator")} desc={t("adm.spectatorDesc")}>
          <Toggle value={form.spectatorEnabled} onChange={(v) => set("spectatorEnabled", v)} />
        </SettingRow>
        <SettingRow title={t("adm.roomNameUnique")} desc={t("adm.roomNameUniqueDesc")}>
          <Toggle value={form.roomNameUnique} onChange={(v) => set("roomNameUnique", v)} />
        </SettingRow>
      </>)}

      {group("adm.grpPool", <>
        <SettingRow title={t("adm.poolEnabled")} desc={t("adm.poolEnabledDesc")}>
          <Toggle value={form.communityPoolEnabled} onChange={(v) => set("communityPoolEnabled", v)} />
        </SettingRow>
        <SettingRow title={t("adm.poolShare")} desc={t("adm.poolShareDesc")}>
          <NumberSetting value={form.communityPoolSharePct} min={0} max={100} onChange={(v) => set("communityPoolSharePct", v)} />
        </SettingRow>
        <SettingRow title={t("adm.profanity")} desc={t("adm.profanityDesc")}>
          <Toggle value={form.profanityFilterEnabled} onChange={(v) => set("profanityFilterEnabled", v)} />
        </SettingRow>
      </>)}

      {group("adm.grpBanner", <>
        <SettingRow title={t("adm.announceOn")} desc={t("adm.announceOnDesc")}>
          <Toggle value={form.announcementEnabled} onChange={(v) => set("announcementEnabled", v)} />
        </SettingRow>
        <SettingRow title={t("adm.announceText")}>
          <input className="input w-full max-w-sm" maxLength={200} placeholder={t("adm.announcePh")}
            value={form.announcementText} onChange={(e) => set("announcementText", e.target.value)} />
        </SettingRow>
      </>)}

      {group("adm.grpSafety2", <>
        <SettingRow title={t("adm.autoFlag")} desc={t("adm.autoFlagDesc")}>
          <NumberSetting value={form.autoFlagReportThreshold ?? 0} min={0} max={100} onChange={(v) => set("autoFlagReportThreshold", v)} />
        </SettingRow>
        <SettingRow title={t("adm.turnTimer")} desc={t("adm.turnTimerDesc")}>
          <NumberSetting value={form.defaultTurnTimerSec ?? 0} min={0} max={300} onChange={(v) => set("defaultTurnTimerSec", v)} />
        </SettingRow>
        <SettingRow title={t("adm.authRate")} desc={t("adm.authRateDesc")}>
          <NumberSetting value={form.authRateLimitPer15Min ?? 30} min={5} max={1000} onChange={(v) => set("authRateLimitPer15Min", v)} />
        </SettingRow>
        <SettingRow title={t("adm.loginRate")} desc={t("adm.loginRateDesc")}>
          <NumberSetting value={form.loginRateLimitPer15Min ?? 10} min={3} max={1000} onChange={(v) => set("loginRateLimitPer15Min", v)} />
        </SettingRow>
        <SettingRow title={t("adm.announceExpiry")} desc={t("adm.announceExpiryDesc")}>
          <div className="flex items-center gap-2">
            <input type="number" min={0} max={720} className="input w-20 px-2 py-1 text-center text-sm"
              value={form.announcementExpiresAt ? Math.max(0, Math.round((form.announcementExpiresAt - Date.now()) / 3600000)) : 0}
              onChange={(e) => {
                const h = parseInt(e.target.value, 10) || 0;
                set("announcementExpiresAt", h > 0 ? Date.now() + h * 3600000 : 0);
              }} />
            <span className="text-xs text-muted">{t("adm.hours")}</span>
          </div>
        </SettingRow>
      </>)}

      {!isSuper && (
        <p className="rounded-xl border border-amber-400/20 bg-amber-400/[.06] px-4 py-3 text-sm text-amber-200">
          {t("adm.superOnlySettings")}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" disabled={saving || !isSuper} onClick={() => save(form)}>
          {saving ? t("adm.setSaving") : t("adm.setSave")}
        </button>
        {defaults && (
          <button className="btn-ghost" disabled={saving || !isSuper} onClick={() => save(defaults)}>
            {t("adm.setReset")}
          </button>
        )}
        {isSuper && (
          <>
            <button className="btn-ghost" disabled={saving} onClick={async () => {
              try {
                const d = await api("/api/admin/settings/export");
                const blob = new Blob([JSON.stringify(d, null, 2)], { type: "application/json" });
                const a = document.createElement("a");
                a.href = URL.createObjectURL(blob);
                a.download = "truth-dare-settings.json";
                a.click();
                URL.revokeObjectURL(a.href);
              } catch (e) { toast(e.message, "error"); }
            }}>{t("adm.exportSettings")}</button>
            <label className="btn-ghost cursor-pointer">
              {t("adm.importSettings")}
              <input type="file" accept="application/json" className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const parsed = JSON.parse(await file.text());
                    await save(parsed.settings || parsed);
                  } catch (err) { toast(err.message, "error"); }
                  e.target.value = "";
                }} />
            </label>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * User Maintenance: search/filter/sort/paginate accounts, bulk
 * ban/unban/force-logout, per-user detail + actions. Super-admin-only
 * actions (grant/revoke admin, delete, reset stats) render only for
 * the super tier and are enforced again server-side; super admin
 * accounts show a shield and expose no destructive actions at all.
 */
function UserMaintenance({ tier }) {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const isSuper = tier === "super";
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(0);
  const [data, setData] = useState({ users: [], total: 0 });
  const [selected, setSelected] = useState(() => new Set());
  // id -> { guest, protected } for exact bulk-delete summary counts,
  // filled from page rows and the select-all (idsOnly) response.
  const [selectedMeta, setSelectedMeta] = useState(() => new Map());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [confirmPhrase, setConfirmPhrase] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [detail, setDetail] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState("");
  useBodyScrollLock(bulkDeleteOpen || Boolean(detail));
  const LIMIT = 25;

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        q, filter, sort, limit: String(LIMIT), offset: String(page * LIMIT),
      });
      const d = await api(`/api/admin/users?${params}`);
      setData({ users: d.users || [], total: d.total || 0 });
    } catch (e) { toast(e.message, "error"); }
  }, [q, filter, sort, page, toast]);

  useEffect(() => { load(); }, [load]);

  const act = async (path, body, method = "POST") => {
    try {
      await api(path, { method, body });
      toast(t("adm.done"), "success");
      setDetail(null);
      load();
    } catch (e) { toast(e.message, "error"); }
  };

  const clearSelection = () => {
    setSelected(new Set());
    setSelectedMeta(new Map());
  };

  const bulk = async (action) => {
    try {
      const d = await api("/api/admin/users/bulk", {
        method: "POST", body: { action, ids: [...selected] },
      });
      const done = d.results.filter((r) => r.ok).length;
      toast(`${done}/${d.results.length} ${t("adm.done")}`, done ? "success" : "error");
      clearSelection();
      load();
    } catch (e) { toast(e.message, "error"); }
  };

  // Select ALL users matching the current search/filter, across pages.
  const selectAllFiltered = async () => {
    try {
      const params = new URLSearchParams({ q, filter, sort, idsOnly: "1" });
      const d = await api(`/api/admin/users?${params}`);
      const guestIds = new Set(d.guestIds || []);
      const protectedIds = new Set(d.protectedIds || []);
      const meta = new Map();
      for (const id of d.ids || []) {
        meta.set(id, { guest: guestIds.has(id), protected: protectedIds.has(id) });
      }
      setSelected(new Set(d.ids || []));
      setSelectedMeta(meta);
    } catch (e) { toast(e.message, "error"); }
  };

  const pageSelectable = data.users.filter((u) => !u.isSuperAdmin);
  const allPageSelected = pageSelectable.length > 0
    && pageSelectable.every((u) => selected.has(u.id));
  const toggleSelectPage = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const u of pageSelectable) {
        if (allPageSelected) next.delete(u.id); else next.add(u.id);
      }
      return next;
    });
    setSelectedMeta((prev) => {
      const next = new Map(prev);
      for (const u of pageSelectable) {
        if (allPageSelected) next.delete(u.id);
        else next.set(u.id, { guest: Boolean(u.isGuest), protected: Boolean(u.isAdmin || u.isSuperAdmin) });
      }
      return next;
    });
  };

  const selectionSummary = (() => {
    let guests = 0;
    let protectedCount = 0;
    for (const id of selected) {
      const m = selectedMeta.get(id);
      if (m?.guest) guests += 1;
      if (m?.protected) protectedCount += 1;
    }
    return {
      total: selected.size,
      guests,
      registered: selected.size - guests,
      protected: protectedCount,
      deletable: selected.size - protectedCount,
    };
  })();

  const bulkDelete = async () => {
    setDeleting(true);
    try {
      const d = await api("/api/admin/users/bulk-delete", {
        method: "POST",
        body: { ids: [...selected], confirmPhrase: confirmPhrase.trim() },
      });
      toast(
        `${d.deleted} ${t("adm.deletedCount")}${d.skipped ? ` · ${d.skipped} ${t("adm.skippedProtected")}` : ""}`,
        d.deleted ? "success" : "error"
      );
      setBulkDeleteOpen(false);
      setConfirmPhrase("");
      clearSelection();
      setPage(0);
      load();
    } catch (e) { toast(e.message, "error"); }
    setDeleting(false);
  };

  const openDetail = async (u) => {
    setConfirmDelete("");
    try {
      const d = await api(`/api/admin/users/${u.id}`);
      setDetail(d.user);
    } catch (e) { toast(e.message, "error"); }
  };

  const toggleSelect = (u) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(u.id)) next.delete(u.id); else next.add(u.id);
      return next;
    });
    setSelectedMeta((prev) => {
      const next = new Map(prev);
      if (next.has(u.id)) next.delete(u.id);
      else next.set(u.id, { guest: Boolean(u.isGuest), protected: Boolean(u.isAdmin || u.isSuperAdmin) });
      return next;
    });
  };

  const filters = ["all", "registered", "guests", "admins", "banned", "flagged", "online"];
  const pages = Math.max(1, Math.ceil(data.total / LIMIT));

  return (
    <div className="space-y-3">
      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input w-full pl-9" placeholder={t("adm.searchUsers")}
              value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          </div>
          <CustomSelect value={sort} onChange={(v) => { setSort(v); setPage(0); }}
            options={["newest", "oldest", "games", "score", "name"].map((v) => ({ value: v, label: t(`adm.sort.${v}`) }))} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {filters.map((f) => (
            <button key={f} onClick={() => { setFilter(f); setPage(0); }}
              className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${filter === f ? "bg-primary text-white" : "bg-white/[0.07] text-zinc-300"}`}>
              {t(`adm.filter.${f}`)}
            </button>
          ))}
          <span className="ml-auto text-xs text-muted">{data.total} {t("adm.users")}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-4 w-4 accent-violet-500"
              checked={allPageSelected} onChange={toggleSelectPage}
              aria-label={t("adm.selectAllPage")} />
            {t("adm.selectAllPage")}
          </label>
          <button className="btn-ghost px-3 py-1 text-xs" onClick={selectAllFiltered}>
            {t("adm.selectAllFiltered")} ({data.total})
          </button>
          {selected.size > 0 && (
            <span className="text-sm font-semibold text-violet-200">
              {selected.size} {t("adm.selected")}
            </span>
          )}
        </div>
        {selected.size > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2">
            <span className="text-sm font-semibold">{selected.size} {t("adm.selected")}</span>
            <button className="btn-accent px-3 py-1 text-xs" onClick={() => bulk("ban")}>{t("adm.ban")}</button>
            <button className="btn-secondary px-3 py-1 text-xs" onClick={() => bulk("unban")}>{t("adm.unban")}</button>
            <button className="btn-ghost px-3 py-1 text-xs" onClick={() => bulk("force-logout")}>{t("adm.forceLogout")}</button>
            {isSuper && (
              <button className="btn-accent px-3 py-1 text-xs"
                onClick={() => { setConfirmPhrase(""); setBulkDeleteOpen(true); }}>
                <span className="inline-flex items-center gap-1"><FiTrash2 />{t("adm.bulkDelete")}</span>
              </button>
            )}
            <button className="btn-ghost px-3 py-1 text-xs" onClick={clearSelection}>{t("adm.clear")}</button>
          </div>
        )}
      </div>

      {bulkDeleteOpen && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true"
          onClick={() => !deleting && setBulkDeleteOpen(false)}>
          <div className="card admin-modal-panel w-full max-w-md border border-red-400/25 p-5"
            onClick={(e) => e.stopPropagation()}>
            <p className="flex items-center gap-2 font-bold text-red-300">
              <FiTrash2 /> {t("adm.bulkDeleteTitle")}
            </p>
            <p className="mt-2 text-sm leading-6 text-muted">{t("adm.bulkDeleteDesc")}</p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              {[
                [t("adm.selected"), selectionSummary.total],
                [t("adm.filter.guests"), selectionSummary.guests],
                [t("adm.filter.registered"), selectionSummary.registered],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-white/[0.04] px-2 py-2.5">
                  <p className="tnum font-bold">{value}</p>
                  <p className="text-[11px] text-muted">{label}</p>
                </div>
              ))}
            </div>
            {selectionSummary.protected > 0 && (
              <p className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/[.06] px-3 py-2 text-xs text-amber-200">
                {selectionSummary.protected} {t("adm.bulkDeleteProtected")}
              </p>
            )}
            <p className="mt-4 text-sm">
              {t("adm.bulkDeleteType")}{" "}
              <b className="rounded bg-white/[0.07] px-2 py-0.5 font-mono">DELETE {selectionSummary.total}</b>
            </p>
            <input className="input mt-2 w-full font-mono" autoFocus
              placeholder={`DELETE ${selectionSummary.total}`}
              value={confirmPhrase} onChange={(e) => setConfirmPhrase(e.target.value)} />
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button className="btn-ghost px-3 py-1.5 text-xs" disabled={deleting}
                onClick={() => setBulkDeleteOpen(false)}>{t("adm.cancel")}</button>
              <button className="btn-accent px-3 py-1.5 text-xs"
                disabled={deleting || confirmPhrase.trim() !== `DELETE ${selectionSummary.total}`}
                onClick={bulkDelete}>
                {deleting ? t("adm.deleting") : `${t("adm.bulkDelete")} (${selectionSummary.deletable})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {data.users.map((u) => (
        <div key={u.id} className="card flex flex-wrap items-center gap-3 p-3.5">
          <input type="checkbox" className="h-4 w-4 accent-violet-500"
            checked={selected.has(u.id)} onChange={() => toggleSelect(u)}
            disabled={u.isSuperAdmin} aria-label={u.username} />
          <Avatar user={u} size={34} />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
              {u.username}
              {u.isSuperAdmin && <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200"><FiShield />{t("adm.superAdmin")}</span>}
              {!u.isSuperAdmin && u.isAdmin && <span className="rounded bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">{t("adm.admin")}</span>}
              {u.banned && <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">{t("adm.banned")}</span>}
              {u.flagged && <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold text-orange-200">{t("adm.flagged")}</span>}
              {u.isGuest && <span className="text-xs text-muted">({t("adm.guestTag")})</span>}
              {u.online && <span className="status-dot" aria-hidden />}
            </p>
            <p className="truncate text-xs text-muted">
              {u.email || "—"} · {u.stats?.gamesPlayed || 0} {t("adm.games")} · {u.stats?.totalScore || 0} pts
              {u.createdAt ? ` · ${new Date(u.createdAt).toLocaleDateString()}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => openDetail(u)}>{t("adm.details")}</button>
            {!u.isSuperAdmin && (u.banned ? (
              <button className="btn-secondary px-3 py-1.5 text-xs"
                onClick={() => act(`/api/admin/users/${u.id}/unban`)}>{t("adm.unban")}</button>
            ) : (
              <button className="btn-accent px-3 py-1.5 text-xs"
                onClick={() => act(`/api/admin/users/${u.id}/ban`)}>{t("adm.ban")}</button>
            ))}
          </div>
        </div>
      ))}
      {data.users.length === 0 && <p className="text-muted">{t("adm.noUsers")}</p>}

      <div className="flex items-center justify-center gap-3">
        <button className="btn-ghost px-3 py-1 text-xs" disabled={page <= 0}
          onClick={() => setPage((p) => p - 1)}>←</button>
        <span className="text-sm text-muted">{page + 1} / {pages}</span>
        <button className="btn-ghost px-3 py-1 text-xs" disabled={page + 1 >= pages}
          onClick={() => setPage((p) => p + 1)}>→</button>
      </div>

      {detail && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true"
          onClick={() => setDetail(null)}>
          <div className="card admin-modal-panel w-full max-w-lg p-5"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <Avatar user={detail} size={44} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 font-bold">
                  {detail.username}
                  {detail.isSuperAdmin && <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200"><FiShield />{t("adm.superAdmin")}</span>}
                  {!detail.isSuperAdmin && detail.isAdmin && <span className="rounded bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">{t("adm.admin")}</span>}
                </p>
                <p className="truncate text-xs text-muted">{detail.email || "—"} · ID {detail.id}</p>
              </div>
              <button className="btn-ghost p-1.5" onClick={() => setDetail(null)} aria-label="Close"><FiX /></button>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[
                [t("adm.games"), detail.stats?.gamesPlayed || 0],
                ["Truths", detail.stats?.truthsAnswered || 0],
                ["Dares", detail.stats?.daresCompleted || 0],
                [t("adm.reportsAgainst"), detail.counts?.reportsAgainst || 0],
                [t("adm.reportsFiled"), detail.counts?.reportsFiled || 0],
                [t("adm.friends"), detail.counts?.friends || 0],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-white/[0.04] px-2 py-2.5">
                  <p className="tnum font-bold">{value}</p>
                  <p className="text-[11px] text-muted">{label}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs leading-5 text-muted">
              {detail.online ? `🟢 ${t("adm.online")}` : `⚪ ${t("adm.offline")}`}
              {detail.liveRoomCode ? ` · ${t("adm.inRoom")} ${detail.liveRoomCode}` : ""}
              {detail.createdAt ? ` · ${t("adm.joined")} ${new Date(detail.createdAt).toLocaleDateString()}` : ""}
              {detail.lastSeenAt ? ` · ${t("adm.lastSeen")} ${new Date(detail.lastSeenAt).toLocaleString()}` : ""}
            </p>

            {!detail.isSuperAdmin && (
              <div className="mt-4 flex flex-wrap gap-2">
                {detail.banned ? (
                  <button className="btn-secondary px-3 py-1.5 text-xs"
                    onClick={() => act(`/api/admin/users/${detail.id}/unban`)}>{t("adm.unban")}</button>
                ) : (
                  <button className="btn-accent px-3 py-1.5 text-xs"
                    onClick={() => act(`/api/admin/users/${detail.id}/ban`)}>{t("adm.ban")}</button>
                )}
                <button className="btn-ghost px-3 py-1.5 text-xs"
                  onClick={() => act(`/api/admin/users/${detail.id}/force-logout`)}>{t("adm.forceLogout")}</button>
                {detail.flagged && (
                  <button className="btn-ghost px-3 py-1.5 text-xs"
                    onClick={() => act(`/api/admin/users/${detail.id}/clear-flag`)}>{t("adm.clearFlag")}</button>
                )}
                {isSuper && !detail.isGuest && (
                  detail.isAdmin ? (
                    <button className="btn-ghost px-3 py-1.5 text-xs text-red-300"
                      onClick={() => {
                        if (window.confirm(t("adm.revokeAdminConfirm"))) {
                          act(`/api/admin/users/${detail.id}/admin`, { isAdmin: false });
                        }
                      }}>{t("adm.revokeAdmin")}</button>
                  ) : (
                    <button className="btn-ghost px-3 py-1.5 text-xs"
                      onClick={() => {
                        if (window.confirm(t("adm.grantAdminConfirm"))) {
                          act(`/api/admin/users/${detail.id}/admin`, { isAdmin: true });
                        }
                      }}>{t("adm.grantAdmin")}</button>
                  )
                )}
                {isSuper && (
                  <button className="btn-ghost px-3 py-1.5 text-xs"
                    onClick={() => {
                      if (window.confirm(t("adm.resetStatsConfirm"))) {
                        act(`/api/admin/users/${detail.id}/reset-stats`);
                      }
                    }}>{t("adm.resetStats")}</button>
                )}
              </div>
            )}

            {isSuper && !detail.isSuperAdmin && !detail.isAdmin && (
              <div className="mt-5 rounded-xl border border-red-400/20 bg-red-400/[.05] p-3.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-red-300">
                  <FiTrash2 /> {t("adm.deleteUser")}
                </p>
                <p className="mt-1 text-xs text-muted">{t("adm.deleteUserDesc")}</p>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <input className="input min-w-44 flex-1" placeholder={detail.username}
                    value={confirmDelete} onChange={(e) => setConfirmDelete(e.target.value)} />
                  <button className="btn-accent px-3 py-1.5 text-xs"
                    disabled={confirmDelete !== detail.username}
                    onClick={() => act(`/api/admin/users/${detail.id}`,
                      { confirmUsername: confirmDelete }, "DELETE")}>
                    {t("adm.deleteUser")}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CommunityManager() {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const [items, setItems] = useState([]);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [bulkKind, setBulkKind] = useState("truth");
  const [bulkCategory, setBulkCategory] = useState("funny");

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ q });
      if (kind !== "all") params.set("kind", kind);
      const d = await api(`/api/admin/community-cards?${params}`);
      setItems(d.items || []);
    } catch (e) { toast(e.message, "error"); }
  }, [q, kind, toast]);

  useEffect(() => { load(); }, [load]);

  const bulkCards = async (active) => {
    try {
      const d = await api("/api/admin/cards/bulk", {
        method: "POST", body: { kind: bulkKind, category: bulkCategory, active },
      });
      toast(`${d.count} ${t("adm.done")}`, "success");
    } catch (e) { toast(e.message, "error"); }
  };

  return (
    <div className="space-y-3">
      <div className="card p-4">
        <h3 className="font-bold">{t("adm.bulkCards")}</h3>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <CustomSelect value={bulkKind} onChange={setBulkKind}
            options={[{ value: "truth", label: "Truth" }, { value: "dare", label: "Dare" }]} />
          <CustomSelect value={bulkCategory} onChange={setBulkCategory}
            options={CATEGORIES.map((c) => ({ value: c, label: c }))} />
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => bulkCards(true)}>{t("adm.enableAll")}</button>
          <button className="btn-accent px-3 py-1.5 text-xs" onClick={() => bulkCards(false)}>{t("adm.disableAll")}</button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-52 flex-1">
          <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input w-full pl-9" placeholder={t("adm.searchCards")}
            value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {["all", "truth", "dare"].map((k) => (
          <button key={k} onClick={() => setKind(k)}
            className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${kind === k ? "bg-primary text-white" : "bg-white/[0.07] text-zinc-300"}`}>
            {k}
          </button>
        ))}
      </div>
      {items.map((c) => (
        <div key={c.id} className={`flex flex-wrap items-center gap-3 rounded-xl px-4 py-2.5 ${c.active ? "bg-white/[0.04]" : "bg-white/[0.02] opacity-50"}`}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{c.textEn || c.textBn}</p>
            <p className="truncate text-xs text-muted">
              {c.kind} · {c.category} · {c.language}{c.adult ? " · 18+" : ""} · {c.mode}
            </p>
          </div>
          <button className="btn-ghost px-3 py-1 text-xs"
            onClick={async () => {
              try { await api(`/api/admin/community-cards/${c.id}`, { method: "PATCH", body: { active: !c.active } }); load(); }
              catch (e) { toast(e.message, "error"); }
            }}>
            {c.active ? t("adm.disable") : t("adm.enable")}
          </button>
          <button className="btn-ghost px-3 py-1 text-xs text-red-300"
            onClick={async () => {
              try { await api(`/api/admin/community-cards/${c.id}`, { method: "DELETE" }); load(); }
              catch (e) { toast(e.message, "error"); }
            }}>
            {t("adm.delete")}
          </button>
        </div>
      ))}
      {items.length === 0 && <p className="text-muted">{t("adm.noCards")}</p>}
    </div>
  );
}

function SystemManager({ tier }) {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const [sys, setSys] = useState(null);
  const [audit, setAudit] = useState(null);

  useEffect(() => {
    api("/api/admin/system").then(setSys).catch((e) => toast(e.message, "error"));
    if (tier === "super") {
      api("/api/admin/audit-log?limit=100")
        .then((d) => setAudit(d.items || []))
        .catch((e) => toast(e.message, "error"));
    }
  }, [tier, toast]);

  if (!sys) return <p className="text-muted">Loading…</p>;
  const uptime = `${Math.floor(sys.uptimeSec / 3600)}h ${Math.floor((sys.uptimeSec % 3600) / 60)}m`;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          [t("adm.uptime"), uptime],
          [t("adm.memory"), `${sys.memoryMb.rss} MB`],
          [t("adm.dataLayer"), sys.dataLayer],
          ["Node", sys.nodeVersion],
          [t("adm.online"), sys.onlinePlayers],
          [t("adm.activeRooms"), sys.activeRooms],
          [t("adm.sessionLength"), sys.jwtExpiresIn],
          [t("adm.pointsSystem"), sys.pointsEnabled ? "ON" : "OFF"],
        ].map(([label, value]) => (
          <div key={label} className="card p-4">
            <p className="tnum text-lg font-bold">{value}</p>
            <p className="text-xs text-muted">{label}</p>
          </div>
        ))}
      </div>
      <div className="card p-5">
        <h3 className="font-bold">{t("adm.dbCounts")}</h3>
        <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 sm:grid-cols-3">
          {Object.entries(sys.counts).map(([name, count]) => (
            <p key={name} className="flex justify-between text-sm">
              <span className="text-muted">{name}</span>
              <b className="tnum">{count}</b>
            </p>
          ))}
        </div>
      </div>
      {tier === "super" && (
        <div className="card p-5">
          <h3 className="font-bold">{t("adm.auditLog")}</h3>
          <div className="mt-3 space-y-1.5">
            {(audit || []).map((a) => (
              <p key={a.id} className="rounded-lg bg-white/[0.04] px-3 py-2 text-xs leading-5">
                <b>{a.adminName || a.adminId}</b> · {a.action}
                {a.targetName ? ` · ${a.targetName}` : ""}
                <span className="text-muted"> · {new Date(a.createdAt).toLocaleString()}</span>
              </p>
            ))}
            {audit && audit.length === 0 && <p className="text-sm text-muted">{t("adm.noAudit")}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Reports: stats header, status/reason/search/sort filters, select-all
 * + bulk resolve, and per-report quick actions on the reported user
 * (view / ban / force logout — tier protections enforced server-side,
 * super-admin targets expose no actions).
 */
function ReportsManager({ tier, onChanged }) {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const [reports, setReports] = useState([]);
  const [stats, setStats] = useState(null);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState("");
  const [reason, setReason] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [userView, setUserView] = useState(null);
  useBodyScrollLock(Boolean(userView));
  const LIMIT = 25;

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        sort, limit: String(LIMIT), offset: String(page * LIMIT),
      });
      if (status) params.set("status", status);
      if (reason) params.set("reason", reason);
      if (q.trim()) params.set("q", q.trim());
      const d = await api(`/api/admin/reports?${params}`);
      setReports(d.reports || []);
      setTotal(d.total || 0);
      setStats(d.stats || null);
    } catch (e) { toast(e.message, "error"); }
  }, [status, reason, q, sort, page, toast]);

  useEffect(() => { load(); }, [load]);

  const refresh = () => { load(); if (onChanged) onChanged(); };

  const resolveOne = async (r, s) => {
    try {
      await api(`/api/admin/reports/${r.id}/resolve`, { method: "POST", body: { status: s } });
      refresh();
    } catch (e) { toast(e.message, "error"); }
  };

  const bulkResolve = async (s) => {
    try {
      const d = await api("/api/admin/reports/bulk-resolve", {
        method: "POST", body: { status: s, ids: [...selected] },
      });
      toast(`${d.done}/${d.requested} ${t("adm.done")}`, d.done ? "success" : "error");
      setSelected(new Set());
      refresh();
    } catch (e) { toast(e.message, "error"); }
  };

  const toggleSelect = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const allPageSelected = reports.length > 0 && reports.every((r) => selected.has(r.id));
  const toggleSelectAll = () => setSelected((prev) => {
    const next = new Set(prev);
    for (const r of reports) {
      if (allPageSelected) next.delete(r.id); else next.add(r.id);
    }
    return next;
  });

  const openUser = async (userId) => {
    try {
      const d = await api(`/api/admin/users/${userId}`);
      setUserView(d.user);
    } catch (e) { toast(e.message, "error"); }
  };

  const userAction = async (userId, action) => {
    try {
      await api(`/api/admin/users/${userId}/${action}`, { method: "POST" });
      toast(t("adm.done"), "success");
      setUserView(null);
      refresh();
    } catch (e) { toast(e.message, "error"); }
  };

  const statuses = ["", "open", "reviewed", "actioned", "dismissed"];
  const pages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="space-y-3">
      {stats && (
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="card p-4">
            <p className="tnum text-xl font-bold text-red-300">{stats.open}</p>
            <p className="text-xs text-muted">{t("adm.reportsOpen")}</p>
          </div>
          <div className="card p-4">
            <p className="tnum text-xl font-bold">{stats.today}</p>
            <p className="text-xs text-muted">{t("adm.reportsToday")}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-bold text-muted">{t("adm.topReasons")}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(stats.topReasons || []).map((r) => (
                <button key={r.reason} onClick={() => { setReason(r.reason); setPage(0); }}
                  className="rounded-full bg-white/[0.07] px-2.5 py-0.5 text-xs font-semibold text-zinc-200">
                  {REPORT_REASON_LABELS[r.reason] || r.reason} · {r.count}
                </button>
              ))}
              {(!stats.topReasons || stats.topReasons.length === 0) && (
                <span className="text-xs text-muted">—</span>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <FiSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input w-full pl-9" placeholder={t("adm.searchReports")}
              value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          </div>
          <CustomSelect value={reason} onChange={(v) => { setReason(v); setPage(0); }}
            options={[
              { value: "", label: t("adm.allReasons") },
              ...Object.keys(REPORT_REASON_LABELS).map((r) => ({
                value: r, label: REPORT_REASON_LABELS[r],
              })),
            ]} />
          <CustomSelect value={sort} onChange={(v) => { setSort(v); setPage(0); }}
            options={[
              { value: "newest", label: t("adm.sort.newest") },
              { value: "oldest", label: t("adm.sortOldest") },
            ]} />
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {statuses.map((s) => (
            <button key={s || "all"} onClick={() => { setStatus(s); setPage(0); }}
              className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${status === s ? "bg-primary text-white" : "bg-white/[0.07] text-zinc-300"}`}>
              {s === "" ? t("adm.filter.all") : s}
              {stats && s !== "" ? ` (${stats.byStatus?.[s] || 0})` : ""}
            </button>
          ))}
          <span className="ml-auto text-xs text-muted">{total} {t("adm.reports")}</span>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="h-4 w-4 accent-violet-500"
              checked={allPageSelected} onChange={toggleSelectAll}
              aria-label={t("adm.selectAllPage")} />
            {t("adm.selectAllPage")}
          </label>
          {selected.size > 0 && (
            <>
              <span className="text-sm font-semibold text-violet-200">
                {selected.size} {t("adm.selected")}
              </span>
              {["reviewed", "actioned", "dismissed"].map((s) => (
                <button key={s} className="btn-ghost px-3 py-1 text-xs capitalize"
                  onClick={() => bulkResolve(s)}>{s}</button>
              ))}
              <button className="btn-ghost px-3 py-1 text-xs"
                onClick={() => setSelected(new Set())}>{t("adm.clear")}</button>
            </>
          )}
        </div>
      </div>

      {reports.length === 0 && <p className="text-muted">{t("adm.noReports")}</p>}
      {reports.map((r) => (
        <div key={r.id} className="card flex flex-wrap items-start gap-3 p-4">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-violet-500"
            checked={selected.has(r.id)} onChange={() => toggleSelect(r.id)}
            aria-label={r.targetName || r.id} />
          <span className={`rounded px-2 py-0.5 text-xs font-bold ${r.status === "open" ? "bg-red-500/20 text-red-300" : "bg-white/5 text-muted"}`}>
            {r.status}
          </span>
          <div className="min-w-0 flex-1">
            {r.kind === "card" ? (
              <>
                <p className="text-sm">
                  <span className="mr-1.5 rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-fuchsia-200">Player report · card</span>
                  <b>{r.reporterName || "?"}</b> reported <b>{r.targetName || "—"}</b> over a {r.cardType || "card"} card
                  {r.roomCode ? ` in room ${r.roomCode}` : ""}
                </p>
                <p className="mt-1.5 rounded-lg bg-black/25 px-3 py-2 text-sm font-semibold leading-snug text-white">
                  “{r.cardText || "—"}”
                </p>
                <p className="mt-1.5 text-xs leading-5 text-muted">
                  Reason: <b className="text-zinc-200">{REPORT_REASON_LABELS[r.reason] || r.reason || "—"}</b>
                  {" · "}Source: {r.cardSource || "—"}
                  {r.cardDifficulty ? ` · Difficulty: ${r.cardDifficulty}` : ""}
                  {r.cardCategory ? ` · Category: ${r.cardCategory}` : ""}
                  {r.cardTwist ? " · ⚡ Twist" : ""}
                  <br />
                  Dealt by: <b className="text-zinc-200">{r.dealerName || "—"}</b>
                  {" · "}Answered by (target): <b className="text-zinc-200">{r.targetName || "—"}</b>
                  {" · "}Reported by: <b className="text-zinc-200">{r.reporterName || "—"}</b>
                  <br />
                  Room: {r.roomCode || "—"}
                  {r.roomMode ? ` · Mode: ${r.roomMode}` : ""}
                  {r.roomLanguage ? ` · Language: ${r.roomLanguage}` : ""}
                  {r.roomType ? ` · Type: ${r.roomType}` : ""}
                  {r.roomWinScore ? ` · First to ${r.roomWinScore} pts` : ""}
                  {r.roomMaxPlayers ? ` · Max ${r.roomMaxPlayers} players` : ""}
                  {r.createdAt ? ` · ${new Date(r.createdAt).toLocaleString()}` : ""}
                </p>
              </>
            ) : (
              <>
                <p className="text-sm"><b>{r.reporterName || "?"}</b> reported <b>{r.targetName || "—"}</b>{r.roomCode ? ` in room ${r.roomCode}` : ""}</p>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Reason: <b className="text-zinc-200">{REPORT_REASON_LABELS[r.reason] || r.reason || "—"}</b>
                  {r.targetUserId ? ` · Player ID: ${r.targetUserId}` : ""}
                  {r.roomMode ? ` · Mode: ${r.roomMode}` : ""}
                  {r.roomLanguage ? ` · Language: ${r.roomLanguage}` : ""}
                  {r.roomType ? ` · Type: ${r.roomType}` : ""}
                  {r.createdAt ? ` · ${new Date(r.createdAt).toLocaleString()}` : ""}
                </p>
              </>
            )}
            {r.targetUserId && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <button className="btn-ghost px-3 py-1 text-xs" onClick={() => openUser(r.targetUserId)}>
                  {t("adm.viewUser")}
                </button>
                <button className="btn-accent px-3 py-1 text-xs"
                  onClick={() => {
                    if (window.confirm(t("adm.banReportedConfirm"))) userAction(r.targetUserId, "ban");
                  }}>
                  {t("adm.banReported")}
                </button>
                <button className="btn-ghost px-3 py-1 text-xs"
                  onClick={() => userAction(r.targetUserId, "force-logout")}>
                  {t("adm.forceLogout")}
                </button>
              </div>
            )}
          </div>
          {r.status === "open" && (
            <div className="flex gap-1.5">
              {["reviewed", "actioned", "dismissed"].map((s) => (
                <button key={s} className="btn-ghost px-3 py-1 text-xs capitalize"
                  onClick={() => resolveOne(r, s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}

      <div className="flex items-center justify-center gap-3">
        <button className="btn-ghost px-3 py-1 text-xs" disabled={page <= 0}
          onClick={() => setPage((p) => p - 1)}>←</button>
        <span className="text-sm text-muted">{page + 1} / {pages}</span>
        <button className="btn-ghost px-3 py-1 text-xs" disabled={page + 1 >= pages}
          onClick={() => setPage((p) => p + 1)}>→</button>
      </div>

      {userView && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true"
          onClick={() => setUserView(null)}>
          <div className="card admin-modal-panel w-full max-w-lg p-5"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start gap-3">
              <Avatar user={userView} size={44} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 font-bold">
                  {userView.username}
                  {userView.isSuperAdmin && <span className="inline-flex items-center gap-1 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200"><FiShield />{t("adm.superAdmin")}</span>}
                  {!userView.isSuperAdmin && userView.isAdmin && <span className="rounded bg-violet-500/25 px-1.5 py-0.5 text-[10px] font-bold text-violet-200">{t("adm.admin")}</span>}
                  {userView.banned && <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">{t("adm.banned")}</span>}
                  {userView.flagged && <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold text-orange-200">{t("adm.flagged")}</span>}
                </p>
                <p className="truncate text-xs text-muted">{userView.email || "—"} · ID {userView.id}</p>
              </div>
              <button className="btn-ghost p-1.5" onClick={() => setUserView(null)} aria-label="Close"><FiX /></button>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              {[
                [t("adm.games"), userView.stats?.gamesPlayed || 0],
                [t("adm.reportsAgainst"), userView.counts?.reportsAgainst || 0],
                [t("adm.reportsFiled"), userView.counts?.reportsFiled || 0],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-white/[0.04] px-2 py-2.5">
                  <p className="tnum font-bold">{value}</p>
                  <p className="text-[11px] text-muted">{label}</p>
                </div>
              ))}
            </div>
            {!userView.isSuperAdmin && (
              <div className="mt-4 flex flex-wrap gap-2">
                {userView.banned ? (
                  <button className="btn-secondary px-3 py-1.5 text-xs"
                    onClick={() => userAction(userView.id, "unban")}>{t("adm.unban")}</button>
                ) : (
                  <button className="btn-accent px-3 py-1.5 text-xs"
                    onClick={() => userAction(userView.id, "ban")}>{t("adm.ban")}</button>
                )}
                <button className="btn-ghost px-3 py-1.5 text-xs"
                  onClick={() => userAction(userView.id, "force-logout")}>{t("adm.forceLogout")}</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AdminView() {
  const t = useT();
  const toast = useStore((s) => s.toast);
  const [tab, setTab] = useState("stats");
  const [stats, setStats] = useState(null);
  const [broadcast, setBroadcast] = useState("");
  const [denied, setDenied] = useState(false);
  const [loadError, setLoadError] = useState("");

  const loadStats = useCallback(async () => {
    try {
      const d = await api("/api/admin/stats");
      setStats(d);
      setLoadError("");
    } catch (e) {
      // Only an auth rejection means "not an admin". A network or
      // server failure used to land on the same "Admin access
      // required" card, sending real admins hunting for a permissions
      // problem that did not exist.
      if (e.status === 401 || e.status === 403) setDenied(true);
      else setLoadError(e.message || "Could not load the admin dashboard.");
    }
  }, []);

  useEffect(() => { loadStats(); }, [loadStats]);


  if (loadError && !stats) {
    return (
      <div className="rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm">
        <p className="text-rose-200">{loadError}</p>
        <button onClick={loadStats} className="mt-3 text-xs font-bold text-primary hover:text-white">Try again</button>
      </div>
    );
  }
  if (denied) {
    return (
      <div className="card p-10 text-center">
        <FiLock className="mx-auto text-4xl text-muted" />
        <p className="mt-3 font-semibold">Admin access required</p>
        <p className="mt-1 text-sm text-muted">Your account email must be listed in the server&apos;s ADMIN_EMAILS setting.</p>
      </div>
    );
  }
  if (!stats) return <p className="text-muted">Loading admin dashboard…</p>;

  const tier = stats.adminTier || "admin";
  const tabs = [
    ["stats", "Overview"], ["users", t("adm.tabUsers")],
    ["questions", "Truth Questions"], ["challenges", "Dare Challenges"],
    ["community", t("adm.tabCommunity")],
    ["reports", `Reports (${stats.openReports})`],
    ["settings", t("adm.tabSettings")], ["system", t("adm.tabSystem")],
  ];

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-2">
        {tabs.map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`rounded-full px-4 py-1.5 text-sm ${tab === key ? "bg-primary text-white" : "bg-white/5 text-muted hover:text-white"}`}>
            {label}
          </button>
        ))}
      </div>

      <p className="-mt-2 mb-4 flex items-center gap-1.5 text-xs text-muted">
        <FiShield className={tier === "super" ? "text-amber-300" : "text-violet-300"} />
        {tier === "super" ? t("adm.youAreSuper") : t("adm.youAreAdmin")}
      </p>

      {tab === "stats" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Total Users", stats.totalUsers, FiUsers],
              ["Games Played", stats.totalGames, FiPlay],
              ["Online Now", stats.onlinePlayers, null],
              ["Active Rooms", stats.activeRooms, FiGrid],
              ["Games In Progress", stats.gamesInProgress, FiRotateCw],
              ["Open Reports", stats.openReports, FiFlag],
              ["Tournaments", stats.totalTournaments, FiAward],
            ].map(([label, value, Icon]) => (
              <div key={label} className="card p-4">
                <p className="flex h-5 items-center text-primary">
                  {Icon ? <Icon size={20} /> : <span className="status-dot" aria-hidden />}
                </p>
                <p className="tnum mt-2 text-xl font-bold">{value}</p>
                <p className="text-xs text-muted">{label}</p>
              </div>
            ))}
          </div>
          <div className="card p-5">
            <h3 className="font-bold">Live rooms</h3>
            {stats.liveRooms.length === 0 && <p className="mt-2 text-sm text-muted">No live rooms.</p>}
            <div className="mt-2 space-y-2">
              {stats.liveRooms.map((r) => (
                <div key={r.code} className="rounded-lg bg-white/[0.04] px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <b>{r.name}</b> · {r.code} · {r.mode} · {r.status} · {r.playerCount}/{r.maxPlayers} players
                    </span>
                    <button className="btn-accent px-3 py-1 text-xs"
                      onClick={async () => {
                        if (!window.confirm(t("adm.closeRoomConfirm"))) return;
                        try {
                          await api(`/api/admin/rooms/${r.code}/close`, { method: "POST" });
                          toast(t("adm.done"), "success");
                          loadStats();
                        } catch (e) { toast(e.message, "error"); }
                      }}>
                      {t("adm.closeRoom")}
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(r.players || []).map((pl) => (
                      <span key={pl.userId} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] py-0.5 pl-2.5 pr-1 text-xs">
                        {pl.username}
                        <button className="rounded-full bg-red-500/20 px-2 py-0.5 font-semibold text-red-200"
                          onClick={async () => {
                            try {
                              await api(`/api/admin/rooms/${r.code}/kick`, {
                                method: "POST", body: { userId: pl.userId },
                              });
                              toast(t("adm.done"), "success");
                              loadStats();
                            } catch (e) { toast(e.message, "error"); }
                          }}>
                          {t("adm.kick")}
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
          {tier === "super" && (
            <div className="card p-5">
              <h3 className="font-bold">{t("adm.broadcast")}</h3>
              <p className="mt-1 text-xs text-muted">{t("adm.broadcastDesc")}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <input className="input min-w-56 flex-1" maxLength={300}
                  placeholder={t("adm.broadcastPh")} value={broadcast}
                  onChange={(e) => setBroadcast(e.target.value)} />
                <button className="btn-primary" disabled={!broadcast.trim()}
                  onClick={async () => {
                    try {
                      await api("/api/admin/broadcast", { method: "POST", body: { message: broadcast } });
                      setBroadcast("");
                      toast(t("adm.done"), "success");
                    } catch (e) { toast(e.message, "error"); }
                  }}>
                  {t("adm.send")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "questions" && <CardManager kind="truth" />}
      {tab === "challenges" && <CardManager kind="dare" />}

      {tab === "reports" && <ReportsManager tier={tier} onChanged={loadStats} />}

      {tab === "users" && <UserMaintenance tier={tier} />}
      {tab === "community" && <CommunityManager />}
      {tab === "settings" && <SettingsManager tier={tier} />}
      {tab === "system" && <SystemManager tier={tier} />}

    </div>
  );
}

export default function AdminPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-5xl">
        <h1 className="mb-5 text-2xl font-extrabold">Admin Dashboard</h1>
        <AdminView />
      </div>
    </AuthGuard>
  );
}
