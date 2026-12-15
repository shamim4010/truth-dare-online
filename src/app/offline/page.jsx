"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  FiPlus, FiTrash2, FiRotateCw, FiUsers, FiWifiOff, FiPlay,
  FiCheck, FiMessageCircle, FiRefreshCw, FiArrowLeft, FiHome, FiSettings, FiClock, FiX,
} from "react-icons/fi";
import { OFFLINE_TRUTHS, OFFLINE_DARES } from "@/lib/offlineCards";

/**
 * Offline Mode (advanced, user order 2026-12-15).
 *
 * Flow: Lobby (create room, add every player, pick mode/language)
 *   -> Start -> big game screen (all names around a big spin bottle)
 *   -> Spin -> popup naming the selected player (+ dealer)
 *   -> player picks Truth / Dare (random local card) OR Verbal
 *      (question asked mouth-to-mouth, NO card generated)
 *   -> Complete -> popup closes -> Spin Again.
 *
 * No login, no chat, no points/leaderboard. Questions are bundled in
 * the app (offlineCards.js) and the service worker caches this page,
 * so after one online load it opens and plays with no internet.
 */

const MODE_CATS = {
  classic: ["friendship", "personal", "creative", "random"],
  friends: ["friendship", "funny", "personal"],
  party: ["funny", "embarrassing", "random", "creative"],
  funny: ["funny", "embarrassing"],
  couples: ["relationship", "romantic", "personal"],
  challenge: ["adventure", "personal", "embarrassing", "creative"],
  random: Object.keys(OFFLINE_TRUTHS),
};
const MODES = Object.keys(MODE_CATS);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const MAX_PLAYERS = 12;
const MIN_PLAYERS = 2;

function BottleSvg() {
  // 2D bottle pointing UP at rotation 0; the wrapper rotates it so the
  // mouth lands on the selected player and the back on the dealer.
  return (
    <svg viewBox="0 0 60 180" className="h-full w-full drop-shadow-[0_0_18px_rgba(255,46,136,.55)]" aria-hidden>
      <defs>
        <linearGradient id="td-bottle" x1="0" x2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset=".5" stopColor="#ff2e88" />
          <stop offset="1" stopColor="#f4b53f" />
        </linearGradient>
      </defs>
      <rect x="24" y="2" width="12" height="14" rx="3" fill="#ffd93b" />
      <path d="M25 16 h10 v22 c0 8 13 14 13 30 v92 a14 14 0 0 1 -14 14 h-8 a14 14 0 0 1 -14 -14 V68 c0-16 13-22 13-30 z"
        fill="url(#td-bottle)" stroke="rgba(255,255,255,.55)" strokeWidth="2" />
    </svg>
  );
}

export default function OfflinePage() {
  const [stage, setStage] = useState("lobby"); // "lobby" | "game"
  const [roomName, setRoomName] = useState("");
  const [names, setNames] = useState([]);
  const [input, setInput] = useState("");
  const [mode, setMode] = useState("classic");
  const [lang, setLang] = useState("bn");
  const [spinning, setSpinning] = useState(false);
  const [angle, setAngle] = useState(0);
  const [answerer, setAnswerer] = useState(null);
  const [dealer, setDealer] = useState(null);
  // popup: null | { phase: "choose" | "card" | "verbal", kind?, cat?, text?, alt? }
  const [popup, setPopup] = useState(null);
  const [round, setRound] = useState(0);
  const [completed, setCompleted] = useState(0);
  const [history, setHistory] = useState([]);
  const [sheet, setSheet] = useState(null); // null | "settings" | "history"
  const usedRef = useRef({ truth: new Set(), dare: new Set() });
  const timer = useRef(null);
  const inputRef = useRef(null);

  // Restore the saved lobby (names survive reloads / offline restarts).
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem("td:offline") || "null");
      if (s) {
        setNames(Array.isArray(s.names) ? s.names.slice(0, MAX_PLAYERS) : []);
        setRoomName(typeof s.roomName === "string" ? s.roomName : "");
        if (MODES.includes(s.mode)) setMode(s.mode);
        if (s.lang === "bn" || s.lang === "en") setLang(s.lang);
        if (Array.isArray(s.history)) setHistory(s.history.slice(0, 200));
        if (Number.isFinite(s.completed)) setCompleted(s.completed);
      }
    } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem("td:offline", JSON.stringify({ names, roomName, mode, lang, history: history.slice(0, 200), completed })); } catch { /* ignore */ }
  }, [names, roomName, mode, lang, history, completed]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const canStart = names.length >= MIN_PLAYERS;
  const duplicate = useMemo(
    () => input.trim() && names.some((x) => x.toLowerCase() === input.trim().toLowerCase()),
    [input, names]
  );

  const add = useCallback(() => {
    const n = input.trim().slice(0, 24);
    if (!n || names.length >= MAX_PLAYERS) return;
    if (names.some((x) => x.toLowerCase() === n.toLowerCase())) { setInput(""); return; }
    setNames((prev) => [...prev, n]);
    setInput("");
    inputRef.current?.focus();
  }, [input, names]);

  const startGame = () => {
    if (!canStart) return;
    setStage("game");
    setPopup(null); setAnswerer(null); setDealer(null);
    setRound(0); setCompleted(0);
    usedRef.current = { truth: new Set(), dare: new Set() };
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const backToLobby = () => {
    clearTimeout(timer.current);
    setSpinning(false); setPopup(null); setAnswerer(null); setDealer(null);
    setStage("lobby");
  };

  const closeRoom = () => {
    if (!window.confirm("Room close করবে? Players আর round reset হবে, history থেকে যাবে।")) return;
    clearTimeout(timer.current);
    setSpinning(false); setPopup(null); setAnswerer(null); setDealer(null);
    setNames([]); setRoomName(""); setRound(0); setCompleted(0);
    usedRef.current = { truth: new Set(), dare: new Set() };
    setStage("lobby");
  };

  const renamePlayer = (i) => {
    const next = window.prompt("Player-এর নতুন নাম", names[i]);
    if (next === null) return;
    const n = next.trim().slice(0, 24);
    if (!n) return;
    if (names.some((x, j) => j !== i && x.toLowerCase() === n.toLowerCase())) {
      window.alert("এই নাম আগেই আছে।"); return;
    }
    const old = names[i];
    setNames(names.map((x, j) => (j === i ? n : x)));
    setHistory((h) => h.map((e) => ({
      ...e,
      answerer: e.answerer === old ? n : e.answerer,
      dealer: e.dealer === old ? n : e.dealer,
    })));
  };

  const spin = useCallback(() => {
    if (names.length < MIN_PLAYERS || spinning) return;
    setPopup(null); setAnswerer(null); setDealer(null); setSpinning(true);
    const ai = Math.floor(Math.random() * names.length);
    // Dealer = player nearest the bottle's back (opposite the mouth).
    let di = Math.round(ai + names.length / 2) % names.length;
    if (di === ai) di = (di + 1) % names.length;
    const target = (360 / names.length) * ai;
    setAngle((prev) => {
      const base = Math.ceil(prev / 360) * 360;
      return base + 360 * (4 + Math.floor(Math.random() * 3)) + target;
    });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setAnswerer(ai); setDealer(di); setSpinning(false);
      setRound((r) => r + 1);
      setPopup({ phase: "choose" });
      try { navigator.vibrate?.(80); } catch { /* ignore */ }
    }, 3200);
  }, [names.length, spinning]);

  const deal = useCallback((kind) => {
    const cats = MODE_CATS[mode] || MODE_CATS.classic;
    const pool = kind === "truth" ? OFFLINE_TRUTHS : OFFLINE_DARES;
    const usable = cats.filter((c) => pool[c]?.length);
    // Avoid repeats until the mode's pool for this kind is exhausted.
    let cat = pick(usable) || "random";
    let item = pick(pool[cat]);
    for (let tries = 0; tries < 12 && usedRef.current[kind].has(`${cat}:${item[0]}`); tries++) {
      cat = pick(usable) || cat;
      item = pick(pool[cat]);
    }
    if (usedRef.current[kind].size >= usable.reduce((n, c) => n + pool[c].length, 0)) {
      usedRef.current[kind].clear();
    }
    usedRef.current[kind].add(`${cat}:${item[0]}`);
    setPopup({
      phase: "card", kind, cat,
      text: lang === "bn" ? item[1] : item[0],
      alt: lang === "bn" ? item[0] : item[1],
    });
  }, [mode, lang]);

  const complete = () => {
    if (!popup || answerer === null) return;
    const entry = {
      ts: Date.now(), round,
      answerer: names[answerer] || "", dealer: names[dealer] || "",
      type: popup.phase === "card" ? (popup.kind === "truth" ? "Truth" : "Dare") : "Verbal",
      question: popup.phase === "card" ? popup.text : "মুখে মুখে প্রশ্ন",
      roomName: roomName.trim() || "Offline Room",
    };
    setHistory((h) => [entry, ...h].slice(0, 200));
    setPopup(null);
    setCompleted((c) => c + 1);
    // Answerer/dealer stay highlighted; the big Spin Again button is
    // the next step, exactly as ordered.
  };

  /* ------------------------------ Lobby ------------------------------ */
  if (stage === "lobby") {
    return (
      <div className="page-center"><div className="offline-native-theme mx-auto w-full max-w-xl space-y-5">
        <div className="text-center">
          <p className="eyebrow"><FiWifiOff className="inline" /> Offline Mode · Lobby</p>
          <h1 className="text-3xl font-extrabold">এক ফোনেই সবাই মিলে খেলো</h1>
          <p className="mt-2 text-muted">
            Login লাগবে না, internet লাগবে না, chat নেই। Room বানাও, পাশে থাকা
            সবার নাম add করো, তারপর Start দিলেই বড় spin screen আসবে।
          </p>
        </div>

        <section className="card p-5" aria-label="Offline room lobby">
          <label className="block text-sm font-bold">
            Room name
            <input
              className="input mt-1.5 w-full"
              value={roomName}
              maxLength={40}
              placeholder="যেমন: বন্ধুদের আড্ডা"
              onChange={(e) => setRoomName(e.target.value)}
            />
          </label>

          <h2 className="mt-5 flex items-center gap-2 font-bold">
            <FiUsers /> Players ({names.length}/{MAX_PLAYERS})
          </h2>
          <div className="mt-3 flex gap-2">
            <input
              ref={inputRef}
              className="input min-w-0 flex-1"
              value={input}
              maxLength={24}
              placeholder="নাম লিখো, যেমন Shamim"
              aria-label="Player name"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") add(); }}
            />
            <button className="btn-primary shrink-0" onClick={add} disabled={!input.trim() || names.length >= MAX_PLAYERS}>
              <FiPlus /> Add
            </button>
          </div>
          {duplicate && <p className="mt-2 text-sm text-rose-300">এই নামটা আগেই add করা আছে।</p>}
          {names.length >= MAX_PLAYERS && <p className="mt-2 text-sm text-muted">সর্বোচ্চ {MAX_PLAYERS} জন খেলতে পারবে।</p>}

          <ol className="mt-4 space-y-2">
            {names.map((n, i) => (
              <li key={n} className="room-row flex items-center gap-3 px-4 py-2.5">
                <span className="meta-pill shrink-0">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate font-bold text-white">{n}</span>
                {i === 0 && <span className="meta-pill shrink-0">Host</span>}
                <button
                  className="btn-ghost shrink-0 px-2.5 py-1.5 text-xs"
                  aria-label={`Edit ${n}`}
                  onClick={() => renamePlayer(i)}
                >
                  Edit
                </button>
                <button
                  className="btn-ghost shrink-0 px-2.5 py-1.5 text-xs"
                  aria-label={`Remove ${n}`}
                  onClick={() => setNames(names.filter((_, x) => x !== i))}
                >
                  <FiTrash2 size={14} />
                </button>
              </li>
            ))}
          </ol>
          {names.length === 0 && <p className="mt-3 text-sm text-muted">কমপক্ষে {MIN_PLAYERS} জনের নাম add করো।</p>}
          {names.length === 1 && <p className="mt-3 text-sm text-muted">আরো অন্তত ১ জন add করলেই Start করা যাবে।</p>}

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-bold">
              Mode
              <select className="input mt-1.5 w-full" value={mode} onChange={(e) => setMode(e.target.value)}>
                {MODES.map((m) => <option key={m} value={m}>{m[0].toUpperCase() + m.slice(1)}</option>)}
              </select>
            </label>
            <label className="text-sm font-bold">
              Card language
              <select className="input mt-1.5 w-full" value={lang} onChange={(e) => setLang(e.target.value)}>
                <option value="bn">বাংলা</option>
                <option value="en">English</option>
              </select>
            </label>
          </div>

          <button
            className="btn-primary mt-6 w-full px-8 py-4 text-lg"
            disabled={!canStart}
            onClick={startGame}
          >
            <FiPlay /> Start Game {canStart ? `(${names.length} players)` : ""}
          </button>
          {!canStart && <p className="mt-2 text-center text-xs text-muted">Start করতে কমপক্ষে {MIN_PLAYERS} জন player লাগবে।</p>}
        </section>

        {(names.length > 0 || history.length > 0) && (
          <section className="card p-5" aria-label="Offline history">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">History · {history.length} round · {completed} completed</h2>
              <div className="flex gap-2">
                {history.length > 0 && (
                  <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => { if (window.confirm("সব history মুছে যাবে?")) setHistory([]); }}>
                    Clear History
                  </button>
                )}
                <button className="btn-ghost px-3 py-1.5 text-xs" onClick={closeRoom}>Close Room</button>
              </div>
            </div>
            {history.length === 0
              ? <p className="mt-2 text-sm text-muted">এখনো round history নেই। Complete করলেই এখানে save থাকবে।</p>
              : <ol className="mt-3 space-y-2">{history.slice(0, 10).map((h, i) => (
                  <li key={`${h.ts}-${i}`} className="room-row px-4 py-2.5 text-sm">
                    <b>Round {h.round}</b> · {h.type} · {h.answerer} <span className="text-muted">(dealer: {h.dealer})</span>
                    <br />{h.question}
                  </li>))}</ol>}
          </section>
        )}

        <p className="text-center text-sm text-muted">
          Online room-এ খেলতে চাইলে <Link href="/" className="text-primary hover:underline">home page</Link> থেকে
          Online Mode বেছে নাও। Internet থাকলেও Offline Mode খেলা যায়।
        </p>
      </div></div>
    );
  }

  /* --------------------------- Game screen --------------------------- */
  return (
    <div className="page-center"><div className="offline-native-theme mx-auto w-full max-w-xl space-y-4">
      <div className="text-center">
        <p className="eyebrow"><FiWifiOff className="inline" /> Offline · {mode[0].toUpperCase() + mode.slice(1)}</p>
        <h1 className="truncate text-2xl font-extrabold sm:text-3xl">{roomName.trim() || "Offline Room"}</h1>
        <p className="text-sm text-muted">
          {names.length} players{round > 0 ? ` · Round ${round}` : ""}{completed > 0 ? ` · ${completed} completed` : ""}
        </p>
      </div>

      <section className="card p-4 text-center sm:p-6" aria-label="Spin the bottle">
        <div
          className="relative mx-auto"
          style={{ width: "min(92vw, 560px)", aspectRatio: "1" }}
        >
          <div className="absolute inset-[7%] rounded-full border border-white/10 bg-white/[.03]" aria-hidden />
          {names.map((n, i) => {
            const a = (360 / Math.max(names.length, 1)) * i - 90;
            const rad = (a * Math.PI) / 180;
            const x = 50 + 43 * Math.cos(rad);
            const y = 50 + 43 * Math.sin(rad);
            const active = i === answerer && !spinning;
            const isDealer = i === dealer && !spinning;
            return (
              <div
                key={n}
                className="absolute max-w-[34%] -translate-x-1/2 -translate-y-1/2 truncate rounded-full px-3 py-1.5 text-sm font-bold sm:text-base"
                style={{
                  left: `${x}%`, top: `${y}%`,
                  background: active ? "#ff2e88" : isDealer ? "#ffd93b" : "rgba(255,255,255,.12)",
                  color: isDealer && !active ? "#111" : "#fff",
                  boxShadow: active ? "0 0 28px #ff2e88" : "none",
                  zIndex: active ? 3 : 2,
                }}
                title={n}
              >
                {n}
              </div>
            );
          })}
          <div
            className="absolute left-1/2 top-1/2 select-none"
            aria-hidden
            style={{
              width: "16%", height: "48%",
              transform: `translate(-50%,-50%) rotate(${angle}deg)`,
              transition: spinning ? "transform 3.2s cubic-bezier(.12,.8,.08,1)" : "none",
              zIndex: 1,
            }}
          >
            <BottleSvg />
          </div>
        </div>

        <p className="mt-2 text-xs text-muted">
          Bottle-এর মুখ যার দিকে, সে answerer। Bottle-এর পেছন যার দিকে, সে dealer।
        </p>

        <button
          className="btn-primary mt-4 w-full px-10 py-4 text-xl"
          disabled={spinning || Boolean(popup)}
          onClick={spin}
        >
          <FiRotateCw className={spinning ? "animate-spin" : ""} />
          {spinning ? "Spinning..." : round === 0 ? "Spin Bottle" : "Spin Again"}
        </button>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <button className="btn-ghost px-4 py-3" onClick={() => setSheet("settings")}>
            <FiSettings /> Settings
          </button>
          <button className="btn-ghost px-4 py-3" onClick={() => setSheet("history")}>
            <FiClock /> History
          </button>
        </div>
        {answerer !== null && !spinning && !popup && (
          <p className="mt-3 text-sm text-muted">
            শেষ round: <b className="text-white">{names[answerer]}</b> · Dealer: <b className="text-white">{names[dealer]}</b>
          </p>
        )}
      </section>


      {sheet && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm"
          role="dialog" aria-modal="true" aria-label={sheet === "settings" ? "Settings" : "History"}>
          <div className="card my-auto max-h-[92dvh] w-full max-w-md overflow-y-auto p-6 text-center">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-extrabold">{sheet === "settings" ? "⚙️ Settings" : "🕘 History"}</h2>
              <button className="btn-ghost px-3 py-2" aria-label="Close" onClick={() => setSheet(null)}><FiX /></button>
            </div>
            {sheet === "settings" ? (
              <>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="room-row px-2 py-3"><b className="block text-xl">{round}</b><span className="text-xs text-muted">Round</span></div>
                  <div className="room-row px-2 py-3"><b className="block text-xl">{completed}</b><span className="text-xs text-muted">Completed</span></div>
                  <div className="room-row px-2 py-3"><b className="block text-xl">{names.length}</b><span className="text-xs text-muted">Players</span></div>
                </div>
                <h3 className="mt-5 text-left font-bold">Players Manage (Edit / Remove)</h3>
                <ol className="mt-2 space-y-2">
                  {names.map((n, i) => (
                    <li key={n} className="room-row flex items-center gap-2 px-4 py-2.5">
                      <span className="min-w-0 flex-1 truncate text-left font-bold">{i + 1}. {n}{i === 0 ? " · Host" : ""}</span>
                      <button className="btn-ghost shrink-0 px-2.5 py-1.5 text-xs" onClick={() => renamePlayer(i)}>Edit</button>
                      <button className="btn-ghost shrink-0 px-2.5 py-1.5 text-xs" disabled={names.length <= MIN_PLAYERS}
                        onClick={() => { if (window.confirm(`${n} remove করবে?`)) setNames(names.filter((_, x) => x !== i)); }}>Remove</button>
                    </li>
                  ))}
                </ol>
                <button className="btn-ghost mt-4 w-full px-4 py-3" onClick={() => { setSheet(null); backToLobby(); }}>
                  <FiArrowLeft /> Lobby / Players
                </button>
                <Link href="/" className="btn-ghost mt-2 w-full px-4 py-3"><FiHome /> Home</Link>
                <button className="btn-ghost mt-2 w-full px-4 py-3 !text-rose-300" onClick={() => { setSheet(null); closeRoom(); }}>Close Room</button>
              </>
            ) : (
              <>
                <p className="mt-2 text-sm text-muted">{history.length} round record · {completed} completed</p>
                {history.length === 0
                  ? <p className="mt-3 text-sm text-muted">এখনো কোনো round history নেই। খেলা complete করলেই এখানে save থাকবে।</p>
                  : <ol className="mt-3 space-y-2">{history.slice(0, 30).map((h, i) => (
                      <li key={`${h.ts}-${i}`} className="room-row px-4 py-2.5 text-left text-sm">
                        <b>Round {h.round}</b> · {h.type} · {h.answerer} <span className="text-muted">(dealer: {h.dealer})</span>
                        <br />{h.question}
                      </li>))}</ol>}
                {history.length > 0 && (
                  <button className="btn-ghost mt-4 w-full px-4 py-3 !text-rose-300"
                    onClick={() => { if (window.confirm("সব history মুছে যাবে?")) setHistory([]); }}>Clear History</button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Selected-player popup: choose Truth / Dare card, or verbal. */}
      {popup && answerer !== null && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Selected player ${names[answerer]}`}
        >
          <div className="card my-auto w-full max-w-md p-6 text-center">
            <p className="eyebrow">🎯 Selected Player</p>
            <h2 className="mt-1 break-words text-3xl font-extrabold text-white">{names[answerer]}</h2>
            <p className="mt-1 text-sm text-muted">
              Dealer: <b className="text-white">{names[dealer]}</b> · Round {round}
            </p>

            {popup.phase === "choose" && (
              <>
                <p className="mt-4 text-sm text-muted">কোনটা নেবে? Card নাও, অথবা মুখে মুখে প্রশ্ন হলে Verbal বেছে নাও।</p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <button className="btn-primary px-6 py-4 text-lg" onClick={() => deal("truth")}>Truth</button>
                  <button className="btn-gold-outline px-6 py-4 text-lg" onClick={() => deal("dare")}>Dare</button>
                </div>
                <button
                  className="btn-ghost mt-3 w-full px-6 py-3.5"
                  onClick={() => setPopup({ phase: "verbal" })}
                >
                  <FiMessageCircle /> মুখে মুখে প্রশ্ন (Verbal, card ছাড়া)
                </button>
              </>
            )}

            {popup.phase === "card" && (
              <>
                <div
                  className="mt-5 rounded-2xl p-5 text-left"
                  style={{ background: "linear-gradient(135deg,#3b0764,#831843)", border: "1px solid rgba(255,255,255,.2)" }}
                >
                  <p className="eyebrow">{popup.kind.toUpperCase()} · {popup.cat}</p>
                  <p className="mt-2 text-xl font-bold leading-8 text-white">{popup.text}</p>
                  <p className="mt-2 text-sm text-zinc-300">{popup.alt}</p>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <button className="btn-ghost px-4 py-3" onClick={() => deal(popup.kind)}>
                    <FiRefreshCw /> অন্য card
                  </button>
                  <button className="btn-primary px-4 py-3" onClick={complete}>
                    <FiCheck /> Complete
                  </button>
                </div>
                <button
                  className="btn-ghost mt-3 w-full px-4 py-3 text-sm"
                  onClick={() => setPopup({ phase: "verbal" })}
                >
                  <FiMessageCircle /> Card বাদ, মুখে মুখে প্রশ্ন করব
                </button>
              </>
            )}

            {popup.phase === "verbal" && (
              <>
                <div className="mt-5 rounded-2xl border border-white/15 bg-white/[.05] p-5">
                  <FiMessageCircle className="mx-auto text-3xl text-[#ff7ac0]" aria-hidden />
                  <p className="mt-2 font-bold text-white">মুখে মুখে প্রশ্ন চলছে</p>
                  <p className="mt-1 text-sm leading-6 text-muted">
                    Dealer <b className="text-white">{names[dealer]}</b> মুখে প্রশ্ন করবে,
                    কোনো card generate হবে না। শেষ হলে Complete চাপো।
                  </p>
                </div>
                <button className="btn-primary mt-4 w-full px-6 py-4 text-lg" onClick={complete}>
                  <FiCheck /> Complete
                </button>
                <button
                  className="btn-ghost mt-3 w-full px-4 py-3 text-sm"
                  onClick={() => setPopup({ phase: "choose" })}
                >
                  <FiArrowLeft /> ফিরে যাও, card নেব
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div></div>
  );
}
