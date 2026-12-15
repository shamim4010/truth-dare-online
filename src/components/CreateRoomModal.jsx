"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { FiGlobe, FiLock, FiX } from "react-icons/fi";
import ModeGrid from "@/components/ModeGrid";
import CustomSelect from "@/components/CustomSelect";
import { BottleMark } from "@/components/Logo";
import NumberField from "@/components/NumberField";
import { getSocket } from "@/lib/socket";
import { MODES } from "@/lib/modes";
import { POINTS_ENABLED } from "@/lib/features";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";

// The FULL mode list lives in @/lib/modes (shared with the dashboard
// cards and the room settings select).
const CATEGORIES = ["funny", "friendship", "personal", "relationship", "romantic", "embarrassing", "creative", "adventure", "random"];

/**
 * Create-room popup. Owns the whole create form (name, room type, password,
 * mode presets + selects, numeric limits, categories) and the room:create
 * socket flow; on success it navigates straight into the new room, exactly
 * like the old inline dashboard form did. Rendered only while `open`.
 */
export default function CreateRoomModal({ open, onClose, preset = null }) {
  const toast = useStore((s) => s.toast);
  const t = useT();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null); // { kind: "own" | "taken" | "password", code?, name? }
  const [form, setForm] = useState({
    name: "", password: "", visibility: "public", maxPlayers: 8, mode: "classic",
    language: "mixed", difficulty: "mixed", turnTimerSec: 0, skipLimit: 3,
    winScore: 50, categories: [], maxConsecutiveTruth: 0, maxConsecutiveDare: 0,
  });

  // A Game Modes tile on the dashboard can open the popup with its
  // intensity preset already applied (mode + difficulty pair).
  useEffect(() => {
    if (open && preset) {
      setForm((f) => ({ ...f, mode: preset.mode, difficulty: preset.difficulty }));
    }
  }, [open, preset]);

  // Close on Escape and lock body scroll while the popup is up.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  const createRoom = () => {
    if (form.name.trim().length > 60 || form.maxPlayers < 2 || form.maxPlayers > 12) {
      toast("Please check the room name and player limit.", "error");
      return;
    }
    // Private rooms MUST have a password (the server rejects them
    // without one too) — catch it here with a clear inline message.
    if (form.visibility === "private" && !form.password.trim()) {
      setCreateError({ kind: "password" });
      return;
    }
    setCreating(true);
    setCreateError(null);
    const sock = getSocket();
    const { visibility, ...rest } = form;
    const payload = {
      name: form.name.trim(),
      password: form.password || undefined,
      // Room type alone decides listing + spectating; the password (if any)
      // independently gates seat joins, in public rooms too.
      settings: { ...rest, isPublic: visibility === "public" },
    };
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      sock.off("connect", send);
      setCreating(false);
      if (res?.ok) router.push(`/room/${res.code}`);
      else if (res?.errorCode === "already-have-room") {
        // Server says this user already hosts a live room — show where it is.
        setCreateError({ kind: "own", code: res.roomCode, name: res.roomName });
      } else if (res?.errorCode === "room-name-taken") {
        setCreateError({ kind: "taken", name: res.roomName });
      } else if (res?.errorCode === "password-required") {
        setCreateError({ kind: "password" });
      } else toast(res?.error || "Could not create the room.", "error");
    };
    const send = () => {
      sock.emit("room:create", payload, finish);
    };
    const timeout = setTimeout(() => finish({ error: "Connection timed out. Please try again." }), 12000);
    if (sock.connected) send();
    else sock.once("connect", send);
  };

  // Text / select / checkbox fields only. Numeric fields go through
  // NumberField, which clamps on commit instead of on every keystroke.
  const set = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
  };
  const toggleCat = (c) =>
    setForm((f) => ({
      ...f,
      categories: f.categories.includes(c) ? f.categories.filter((x) => x !== c) : [...f.categories, c],
    }));

  return createPortal(
    <motion.div
      className="modal-backdrop create-room-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
    >
      <motion.div
        className="card create-room-panel w-full max-w-3xl overflow-y-auto p-5 shadow-lift"
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 27 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={t("dash.createTitle")}
      >
        <div className="crown-head" aria-hidden>
          <BottleMark size={62} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-bold">{t("dash.createTitle")}</h2>
          <button type="button" onClick={onClose} className="btn-ghost hit-44 shrink-0" aria-label={t("common.close")}>
            <FiX size={18} />
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ModeGrid
            mode={form.mode}
            difficulty={form.difficulty}
            onPick={(p) => setForm((f) => ({ ...f, mode: p.mode, difficulty: p.difficulty }))}
          />
          <div>
            <label className="label">{t("dash.roomName")}</label>
            <input className="input" maxLength={60} placeholder={t("dash.roomNamePh")} value={form.name} onChange={(e) => { set("name")(e); setCreateError(null); }} />
          </div>
          <div>
            <label className="label">{form.visibility === "private" ? t("dash.passwordReq") : t("dash.passwordOpt")}</label>
            <input className="input" type="password" maxLength={40} placeholder={t("dash.passwordPh")} value={form.password} onChange={(e) => { set("password")(e); setCreateError(null); }} />
          </div>
          <div>
            <label className="label">{t("dash.roomType")}</label>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1" role="group" aria-label={t("dash.roomType")}>
              {[
                { value: "public", icon: FiGlobe, label: t("dash.typePublic") },
                { value: "private", icon: FiLock, label: t("dash.typePrivate") },
              ].map(({ value, icon: Icon, label }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={form.visibility === value}
                  onClick={() => setForm((f) => ({ ...f, visibility: value }))}
                  className={`flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors ${
                    form.visibility === value ? "bg-primary text-[#2A1500]" : "text-muted hover:text-white"
                  }`}
                >
                  <Icon size={15} /> {label}
                </button>
              ))}
            </div>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="label">{t("dash.mode")}</label>
            <div className="pill-group" role="group" aria-label={t("dash.mode")}>
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={form.mode === m.value}
                  onClick={() => setForm((f) => ({ ...f, mode: m.value }))}
                  className={`pill-opt ${form.mode === m.value ? "is-active" : ""}`}
                >
                  {t(m.labelKey)}
                  {m.value === "adult" && <span className="badge-18 ml-1.5">18+</span>}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="label">{t("dash.maxPlayers")}</label>
            <NumberField min={2} max={12} value={form.maxPlayers} onCommit={(n) => setForm((f) => ({ ...f, maxPlayers: n }))} />
          </div>
          <div>
            <label className="label">{t("dash.language")}</label>
            <CustomSelect value={form.language} onChange={(v) => setForm((f) => ({ ...f, language: v }))}
              options={[
                { value: "mixed", label: t("langOpt.mixed") },
                { value: "en", label: t("langOpt.en") },
                { value: "bn", label: t("langOpt.bn") },
              ]} />
          </div>
          <div>
            <label className="label">{t("dash.difficulty")}</label>
            <div className="pill-group pill-group--seg" role="group" aria-label={t("dash.difficulty")}>
              {[
                { value: "mixed", label: t("diff.mixed") },
                { value: "easy", label: t("diff.easy") },
                { value: "medium", label: t("diff.medium") },
                { value: "hard", label: t("diff.hard") },
              ].map((o) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={form.difficulty === o.value}
                  onClick={() => setForm((f) => ({ ...f, difficulty: o.value }))}
                  className={`pill-opt ${form.difficulty === o.value ? "is-active" : ""}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="label">{t("dash.turnTimer")}</label>
            <NumberField min={0} max={300} step={15} value={form.turnTimerSec} onCommit={(n) => setForm((f) => ({ ...f, turnTimerSec: n }))} />
          </div>
          <div>
            <label className="label">{t("dash.skipLimit")}</label>
            <NumberField min={0} max={10} value={form.skipLimit} onCommit={(n) => setForm((f) => ({ ...f, skipLimit: n }))} />
          </div>
          <div>
            <label className="label">{t("dash.maxTruthRow")}</label>
            <CustomSelect value={form.maxConsecutiveTruth} onChange={(v) => setForm((f) => ({ ...f, maxConsecutiveTruth: v }))}
              options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: n === 0 ? t("dash.unlimited") : String(n) }))} />
          </div>
          <div>
            <label className="label">{t("dash.maxDareRow")}</label>
            <CustomSelect value={form.maxConsecutiveDare} onChange={(v) => setForm((f) => ({ ...f, maxConsecutiveDare: v }))}
              options={[0, 1, 2, 3, 4, 5].map((n) => ({ value: n, label: n === 0 ? t("dash.unlimited") : String(n) }))} />
          </div>
          {/* Points-to-win exists only while the points system is on;
              with it off a game has no target and no winner. The stored
              default (50) is still sent, so re-enabling needs no change. */}
          {POINTS_ENABLED && (
            <div>
              <label className="label">{t("dash.pointsToWin")}</label>
              <CustomSelect value={form.winScore} onChange={(v) => setForm((f) => ({ ...f, winScore: v }))}
                options={[25, 50, 75, 100].map((n) => ({ value: n, label: String(n) }))} />
            </div>
          )}
        </div>
        {form.mode === "custom" && (
          <div className="mt-4">
            <label className="label">{t("dash.categories")}</label>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((c) => (
                <button key={c} type="button" onClick={() => toggleCat(c)}
                  aria-pressed={form.categories.includes(c)}
                  className={`rounded-full px-3.5 py-2 text-sm capitalize transition-all duration-200 ease-out active:scale-95 ${form.categories.includes(c) ? "bg-primary font-bold text-[#2A1500]" : "bg-white/5 text-muted hover:bg-white/10 hover:text-white"}`}>
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}
        <p className="mt-4 text-xs leading-5 text-muted">{t("dash.modeHint")}</p>
        {createError?.kind === "own" && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/20 bg-amber-400/[.06] p-4 text-sm">
            <p className="min-w-0 flex-1 text-amber-100">{t("dash.errAlreadyRoom", { name: createError.name, code: createError.code })}</p>
            <Link href={`/room/${createError.code}`} className="btn-primary shrink-0 px-4 py-2 text-sm">{t("dash.goToRoom")}</Link>
          </div>
        )}
        {createError?.kind === "taken" && (
          <div className="mt-4 rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm text-rose-200">
            {t("dash.errNameTaken", { name: createError.name })}
          </div>
        )}
        {createError?.kind === "password" && (
          <div className="mt-4 rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm text-rose-200">
            {t("dash.errPasswordRequired")}
          </div>
        )}
        <div className="mt-5 flex gap-2">
          <button onClick={createRoom} disabled={creating} className="btn-primary btn-gold">
            {creating ? t("dash.creating") : t("dash.createEnter")}
          </button>
          <button onClick={onClose} className="btn-ghost">{t("dash.cancel")}</button>
        </div>
      </motion.div>
    </motion.div>,
    document.body
  );
}