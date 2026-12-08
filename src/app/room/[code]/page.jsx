"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  FiAward, FiCamera, FiCheck, FiClock, FiCopy, FiEye, FiFlag, FiGlobe, FiLock, FiLogOut,
  FiHome, FiMessageCircle, FiMic, FiPause, FiPlay, FiRotateCw, FiSend, FiSettings, FiSkipForward, FiStar,
  FiStopCircle, FiTarget, FiTrendingUp, FiUpload, FiUserPlus, FiUsers, FiVideo, FiX, FiXCircle, FiZap,
} from "react-icons/fi";
import { FaCrown } from "react-icons/fa";
import AuthGuard from "@/components/AuthGuard";
import LoadingScreen from "@/components/LoadingScreen";
import ModeGrid from "@/components/ModeGrid";
import Avatar, { displayNameOf } from "@/components/Avatar";
import CustomSelect from "@/components/CustomSelect";
import Bottle from "@/components/Bottle";
import PlayingCard from "@/components/PlayingCard";
import Confetti from "@/components/Confetti";
import AwardPanel from "@/components/AwardPanel";
import TrophyIcon from "@/components/TrophyIcon";
import CardMeta from "@/components/CardMeta";
import AnimatedNumber from "@/components/AnimatedNumber";
import { playFx } from "@/lib/fx";
import { CrownMark } from "@/components/Logo";
import ChatPanel from "@/components/ChatPanel";
import VoicePanel from "@/components/VoicePanel";
import FloatingReactions from "@/components/FloatingReactions";
import { getSocket } from "@/lib/socket";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";
import { POINTS_ENABLED } from "@/lib/features";

const REACTIONS = ["❤️", "😂", "😮", "👏", "🔥", "🎉"];
// Preset report reasons — mirrors REPORT_REASONS in the server's
// game.js (the server validates against its own copy; no free text).
const REPORT_REASON_KEYS = ["bad-behaviour", "abusive-language", "chat-abuse", "cheating", "other"];

// Last-room persistence for the reconnect feature: while a player is in
// a room we remember which one, so if the app is reopened or the socket
// reconnects elsewhere (e.g. the dashboard), the client can re-enter the
// SAME room automatically instead of asking for the code again. The
// server reserves the seat for a grace window, so the re-entry lands
// back in the seat. Cleared on explicit Leave / room closed / kicked.
const LAST_ROOM_KEY = "td:lastRoom";
function saveLastRoom(code) {
  try { localStorage.setItem(LAST_ROOM_KEY, JSON.stringify({ code, at: Date.now() })); } catch { /* storage unavailable */ }
}
function clearLastRoom() {
  try { localStorage.removeItem(LAST_ROOM_KEY); } catch { /* storage unavailable */ }
}

/**
 * Room header art tile: two neon dice with the gold crown on top,
 * drawn as inline SVG (no external image) to match the reference.
 */
function RoomArtTile() {
  const die = (x, y, size, rotate, pips, fill, pip) => (
    <g transform={`translate(${x} ${y}) rotate(${rotate} ${size / 2} ${size / 2})`}>
      <rect width={size} height={size} rx={size * 0.22} fill={fill} stroke="rgba(240,171,252,.75)" strokeWidth="1.6" />
      {pips.map(([cx, cy], i) => (
        <circle key={i} cx={size * cx} cy={size * cy} r={size * 0.085} fill={pip} />
      ))}
    </g>
  );
  return (
    <div className="room-art-tile" aria-hidden>
      <CrownMark size={34} className="room-art-crown" />
      <svg viewBox="0 0 100 100" className="h-[78%] w-[78%]" aria-hidden focusable="false">
        <defs>
          <linearGradient id="dieA" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#4c1d95" />
            <stop offset="1" stopColor="#1e0745" />
          </linearGradient>
          <linearGradient id="dieB" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#6d28d9" />
            <stop offset="1" stopColor="#2a0a56" />
          </linearGradient>
        </defs>
        {die(6, 34, 52, -10, [[0.28, 0.28], [0.72, 0.28], [0.5, 0.5], [0.28, 0.72], [0.72, 0.72]], "url(#dieA)", "#f0abfc")}
        {die(48, 14, 46, 12, [[0.3, 0.3], [0.7, 0.7]], "url(#dieB)", "#e9d5ff")}
      </svg>
    </div>
  );
}

/** Small line icon for a card type: ice message for Truth, flare bolt for Dare. */
function TypeIcon({ type, size = 14 }) {
  const Icon = type === "truth" ? FiMessageCircle : FiZap;
  return <Icon size={size} className="inline-block align-[-2px]" aria-hidden />;
}

/** Max photos in one multi-image proof (server enforces the same cap). */
const PROOF_PHOTO_MAX_ITEMS = 4;
/** Server per-photo data-URL cap in chars (PROOF_LIMITS.photo in game.js). */
const PROOF_PHOTO_CHAR_LIMIT = 2_200_000;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("unsupported"));
    img.src = src;
  });
}

/**
 * Turn a picked gallery image into a submit-ready JPEG data URL.
 *
 * The old pipeline drew the image on a bare canvas and encoded JPEG —
 * JPEG has no alpha channel, so every transparent pixel of a PNG/WebP
 * (screenshots, downloaded or edited gallery photos) came out PURE BLACK
 * and a mostly-transparent photo rendered as a solid black box. Here the
 * image is flattened onto a WHITE background (how gallery apps show
 * transparency), the decode is validated (HEIC and other formats the
 * browser cannot decode are rejected with an "unsupported" error instead
 * of a black/broken preview), and the encode retries smaller until it
 * fits the server's per-photo cap.
 */
async function processImageFile(file) {
  const raw = await readAsDataUrl(file);
  const img = await loadImage(raw);
  if (!img.naturalWidth || !img.naturalHeight) throw new Error("unsupported");
  for (const [max, quality] of [[1200, 0.82], [900, 0.68], [720, 0.55]]) {
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const out = canvas.toDataURL("image/jpeg", quality);
    if (out.length <= PROOF_PHOTO_CHAR_LIMIT) return out;
  }
  throw new Error("toobig");
}

/**
 * Reject videos the browser cannot actually play (e.g. HEVC .mov files)
 * BEFORE they are accepted — an unplayable video would otherwise show
 * the dealer a black video box. Resolves when metadata loads.
 */
function validateVideoFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    const done = (ok) => { URL.revokeObjectURL(url); ok ? resolve() : reject(new Error("unsupported")); };
    video.onloadedmetadata = () => done(video.videoWidth > 0);
    video.onerror = () => done(false);
    video.preload = "metadata";
    video.src = url;
  });
}

const MEDIA_MAX = { photo: 8 * 1024 * 1024, video: 20 * 1024 * 1024, voice: 8 * 1024 * 1024 };

/**
 * Numeric field that only clamps on commit (blur / Enter), never per
 * keystroke — the same pattern as the dashboard's NumberField, duplicated
 * here for the lobby settings editor so typing is never fought.
 */
function NumberField({ value, min, max, step, onCommit }) {
  const [text, setText] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(String(value));
  }, [value, editing]);
  const commit = (raw) => {
    const n = parseInt(raw, 10);
    if (Number.isNaN(n)) {
      setText(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, n));
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };
  return (
    <input
      className="input"
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      value={text}
      onFocus={() => setEditing(true)}
      onChange={(e) => setText(e.target.value)}
      onBlur={(e) => { setEditing(false); commit(e.target.value); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
    />
  );
}

const SETTING_MODES = ["classic", "friends", "party", "funny", "couples", "challenge", "random", "custom", "solo", "adult"];
const SETTING_CATEGORIES = ["funny", "friendship", "personal", "relationship", "romantic", "embarrassing", "creative", "adventure", "random"];

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/** Renders a proof payload with the right element for its media type. */
function ProofMedia({ data, mediaType, className = "" }) {
  if (!data) return null;
  if (mediaType === "video") {
    return <video src={data} controls className={`mx-auto max-h-80 w-full rounded-xl ${className}`} />;
  }
  if (mediaType === "voice") {
    return <audio src={data} controls className={`mx-auto w-full max-w-md ${className}`} />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={data} alt="Dare proof" className={`mx-auto max-h-80 rounded-xl ${className}`} />;
}

/**
 * Renders a whole proof submission: a multi-item gallery when the
 * submission carries `items` (multi-image proofs), otherwise the
 * legacy single payload (`data` + `mediaType`, or lastProof's `image`).
 */
function ProofGallery({ items, data, mediaType }) {
  const list = Array.isArray(items) && items.length
    ? items
    : (data ? [{ data, mediaType: mediaType || "photo" }] : []);
  if (!list.length) return null;
  if (list.length === 1) {
    return <ProofMedia data={list[0].data} mediaType={list[0].mediaType || mediaType || "photo"} />;
  }
  return (
    <div className="grid grid-cols-2 gap-2">
      {list.map((item, i) => (
        <ProofMedia
          key={i}
          data={item.data}
          mediaType={item.mediaType || "photo"}
          className="h-40 w-full object-cover"
        />
      ))}
    </div>
  );
}

function LoadingCard({ type }) {
  const t = useT();
  return (
    <motion.div
      initial={{ rotateY: 90, opacity: 0 }}
      animate={{ rotateY: 0, opacity: 1 }}
      className="mx-auto w-full max-w-sm"
      style={{ perspective: 800 }}
    >
      <div className="challenge-card relative overflow-hidden p-7 text-center sm:p-9">
        <motion.div
          animate={{ rotateY: [0, 180, 360] }}
          transition={{ repeat: Infinity, duration: 2.2, ease: "easeInOut" }}
          className={`flex justify-center ${type === "truth" ? "text-secondary" : "text-accent"}`}
        >
          {type === "truth" ? <FiMessageCircle size={44} /> : <FiZap size={44} />}
        </motion.div>
        <p className="mt-4 font-semibold">
          {type === "truth" ? t("room.loadingTruth") : t("room.loadingDare")}
        </p>
        <p className="mt-1 text-sm text-muted">{t("room.preparingCard")}</p>
        <div className="mt-5 flex justify-center gap-1.5">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="h-2 w-2 rounded-full bg-white/70"
              animate={{ y: [0, -6, 0] }}
              transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }}
            />
          ))}
        </div>
      </div>
    </motion.div>
  );
}

const MEDIUM_OPTIONS = ["text", "photo", "video", "voice", "any"];
// Truth answers are TEXT ONLY — its format picker offers nothing else.
const TRUTH_MEDIUM_OPTIONS = ["text"];

/**
 * Pill selector for an answer medium (text / photo / video / voice / any).
 * Pass options={TRUTH_MEDIUM_OPTIONS} for Truth contexts.
 */
function MediumSelector({ value, onChange, options = MEDIUM_OPTIONS }) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      {options.map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={`rounded-full px-3.5 py-2 text-xs font-semibold transition-all duration-200 ease-out active:scale-95 ${
            value === m ? "bg-primary font-bold text-[#2A1500] shadow-pop" : "bg-white/5 text-muted hover:bg-white/10 hover:text-white"
          }`}
        >
          {t(`medium.${m}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * Turn countdown chip. The 500ms tick lives HERE, in this tiny
 * component, instead of in RoomPage state: previously every tick
 * re-rendered the entire room page (bottle board, chat, voice panel)
 * twice a second for the whole duration of every timed turn.
 */
function TurnCountdown({ deadline }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!deadline) return undefined;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, [deadline]);
  if (!deadline) return null;
  const secondsLeft = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <span className={`tnum rounded-md px-2 py-0.5 font-mono ${secondsLeft <= 10 ? "bg-red-500/25 text-red-200" : "bg-white/5"}`}>
      <FiClock size={12} className="inline align-[-2px]" /> {secondsLeft}s
    </span>
  );
}

export default function RoomPage() {
  const { code } = useParams();
  const router = useRouter();
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const t = useT();
  // Live refs for values the long-lived socket effect closes over: the
  // effect runs once per (user, room), so reading `password` / `t` from
  // its closure would freeze them at their first-render values (an
  // emptied password on reconnect, the mount-time language in toasts).
  const tRef = useRef(t);
  tRef.current = t;
  const [socket, setSocket] = useState(null);
  const [room, setRoom] = useState(null);
  const [joinError, setJoinError] = useState("");
  const [needPassword, setNeedPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [spinEvent, setSpinEvent] = useState(null);
  const lastSpinIdRef = useRef(0); // highest server spinId already turned into a spinEvent
  const [customText, setCustomText] = useState("");
  const [customMedium, setCustomMedium] = useState(null); // null = use the default for the card type
  const [preview, setPreview] = useState(null); // my private random-card preview (dealer only)
  const [previewMedium, setPreviewMedium] = useState("text");
  const [anyChoice, setAnyChoice] = useState(null); // answerer's own pick when the card medium is "any"
  const [answer, setAnswer] = useState("");
  // True between emitting an answer/proof and the server moving the turn
  // on (or rejecting it): locks the submit button against double-taps
  // WITHOUT discarding the local answer/proof — see the submit handlers.
  const [submitSent, setSubmitSent] = useState(false);
  const [proofData, setProofData] = useState("");
  // Photo proofs can carry several images at once (multi-image proof);
  // video/voice proofs stay single-file in proofData.
  const [proofImages, setProofImages] = useState([]);
  const proofImagesRef = useRef([]);
  const updateProofImages = (next) => {
    proofImagesRef.current = next;
    setProofImages(next);
  };
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef(null);
  const recChunksRef = useRef([]);
  const recStreamRef = useRef(null);
  const [summary, setSummary] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState("bad-behaviour");
  // Players this client has already reported this game (the server
  // enforces one report per reporter→target per game; this just keeps
  // the button state honest).
  const [reportedPlayers, setReportedPlayers] = useState([]);
  // Card report (safety): the reportKey captured when the modal opens
  // (the live card could change while it is up), the chosen preset
  // reason, and the keys this client has already reported this session.
  const [cardReportKey, setCardReportKey] = useState(null);
  const [cardReportReason, setCardReportReason] = useState("bad-behaviour");
  const [reportedKeys, setReportedKeys] = useState([]);
  // Set only by the explicit Leave button: a plain unmount (navigation,
  // tab close, app kill) must NOT free the seat — the reconnect grace
  // window owns it then.
  const explicitLeaveRef = useRef(false);
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  // Spectator -> player join-request state. Joining from Watch is a
  // request the HOST approves; the pending list itself lives in room
  // state (room.joinRequests), this is only local send/notice state.
  const [reqBusy, setReqBusy] = useState(false);
  const [reqError, setReqError] = useState("");
  const [reqNotice, setReqNotice] = useState(""); // e.g. "host declined" note in the banner
  const joinedRef = useRef(false);
  const passwordRef = useRef("");
  passwordRef.current = password;
  // Last applied room view, serialised: room:update and room:sync both
  // deliver the full view, and the 20s safety poll usually returns the
  // IDENTICAL state. Replacing state with a fresh-but-equal object
  // re-rendered the whole page every poll for nothing — identical
  // payloads are now dropped before they reach setRoom.
  const roomJsonRef = useRef("");
  const applyRoom = (r) => {
    if (!r) return;
    let j = "";
    try { j = JSON.stringify(r); } catch { j = ""; }
    if (j && j === roomJsonRef.current) return;
    roomJsonRef.current = j;
    setRoom(r);
  };
  // Mid-game join by code/invite: the join becomes a request to the
  // host, so this client waits OUTSIDE the room until the host decides.
  const [joinPending, setJoinPending] = useState(false);
  const [joinDeclined, setJoinDeclined] = useState(null); // { canWatch } after a decline
  const syncRef = useRef(null); // latest room:sync closure, used by the resync triggers
  // Lobby settings editor (host only).
  const [showSettings, setShowSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState(null);
  const [settingsError, setSettingsError] = useState("");
  const [settingsBusy, setSettingsBusy] = useState(false);
  // Set from the URL (?watch=1, e.g. from the Watch page) before joining:
  // watch mode joins as a spectator instead of taking a player seat.
  const watchModeRef = useRef(false);

  const doJoin = useCallback((sock, pw) => {
    sock.emit("room:join", { code, password: pw || undefined }, (res) => {
      if (!res?.ok) {
        if ((res?.error || "").toLowerCase().includes("password")) {
          setNeedPassword(true);
          setJoinError(tRef.current("room.wrongPassword"));
        } else {
          setJoinError(res?.error || "Could not join the room.");
        }
        return;
      }
      setNeedPassword(false);
      setJoinError("");
      if (res.pending) {
        // Mid-game join: the server turned this into a join REQUEST to
        // the host instead of seating us. Wait outside the room; the
        // decision arrives as room:join-decision.
        setJoinPending(true);
        setJoinDeclined(null);
        toast(t("room.requestSent"), "success");
        return;
      }
      joinedRef.current = true;
      if (res.spectator) toast(t("room.spectatorJoin"), "info");
    });
  }, [code, toast]);

  const doWatch = useCallback((sock, pw) => {
    sock.emit("room:watch", { code, password: pw || undefined }, (res) => {
      if (!res?.ok) {
        if ((res?.error || "").toLowerCase().includes("password")) {
          setNeedPassword(true);
          setJoinError(tRef.current("room.wrongPassword"));
        } else {
          setJoinError(res?.error || "Could not watch the room.");
        }
        return;
      }
      setNeedPassword(false);
      setJoinError("");
      joinedRef.current = true;
      if (res.spectator) toast(t("room.watchingJoin"), "info");
    });
  }, [code, toast]);

  const doEnter = useCallback((sock, pw) => {
    if (watchModeRef.current) doWatch(sock, pw);
    else doJoin(sock, pw);
  }, [doJoin, doWatch]);

  useEffect(() => {
    if (!user) return;
    watchModeRef.current = new URLSearchParams(window.location.search).get("watch") === "1";
    const sock = getSocket();
    setSocket(sock);
    // Resync: ask the server for the authoritative room state and apply
    // it wholesale. Used on reconnects, when the tab becomes visible
    // again, and by the periodic safety poll below — any room:update
    // missed during a network blip self-heals here instead of leaving a
    // stale screen that only a manual reload could fix.
    const doSync = () => {
      sock.emit("room:sync", { code }, (res) => {
        if (res?.ok && res.room) {
          applyRoom(res.room);
          return;
        }
        if (res?.ok && res.pending) {
          // Our mid-game join request is still waiting on the host.
          setJoinPending(true);
          return;
        }
        // Not a member (anymore) — fall back to a fresh join/watch.
        joinedRef.current = false;
        doEnter(sock, passwordRef.current);
      });
    };
    syncRef.current = doSync;
    const onConnect = () => {
      // The first connect joins; every REconnect resyncs instead (a
      // full re-join would spam "joined the room" chat lines and
      // duplicate member records for every network blip).
      if (joinedRef.current) doSync();
      else doEnter(sock, passwordRef.current);
    };
    sock.on("connect", onConnect);
    if (sock.connected) {
      if (joinedRef.current) doSync();
      else doEnter(sock, passwordRef.current);
    }
    const onUpdate = (r) => applyRoom(r);
    const onSpin = (e) => {
      if (e && typeof e.spinId === "number") {
        if (e.spinId <= lastSpinIdRef.current) return; // already handled (see state-derived trigger below)
        lastSpinIdRef.current = e.spinId;
      }
      setSpinEvent({ ...e, at: Date.now() });
    };
    const onToast = ({ message }) => {
      toast(message, "error");
      // A server rejection of a just-sent answer/proof arrives here:
      // re-arm the submit button. The local answer/proof itself is KEPT
      // (it is only cleared by the phase-change effect, on success), so
      // the player can fix and resend instead of picking or recording
      // the file all over again.
      setSubmitSent(false);
    };
    const onEnded = (data) => setSummary(data);
    const onKicked = () => {
      clearLastRoom();
      toast(tRef.current("room.kicked"), "error");
      router.push("/");
    };
    const onClosed = ({ reason } = {}) => {
      // The server has already detached this socket from the room.
      joinedRef.current = false;
      clearLastRoom();
      toast(tRef.current(reason === "empty" ? "room.closedEmpty" : "room.closedByHost"), "info");
      router.push("/");
    };
    const onPreview = ({ card } = {}) => {
      if (!card) return;
      setPreview(card);
      // Preselect the medium: the pool suggestion for dares, text for truths.
      setPreviewMedium(
        card.type === "dare"
          ? (["photo", "video", "voice"].includes(card.proofType) ? card.proofType : "any")
          : "text"
      );
    };
    const onPreviewClear = () => {
      setPreview(null);
      toast(tRef.current("room.previewExpired"), "info");
    };
    const onJoinRequest = ({ username, source } = {}) => {
      // Only the host's sockets in this room ever receive this event —
      // the Accept/Decline prompt itself renders from room.joinRequests.
      toast(tRef.current(source === "code" ? "room.joinRequestFromCode" : "room.joinRequestFrom", { name: username || "" }), "info");
    };
    const onJoinDecision = ({ accepted, source, canWatch } = {}) => {
      // Only the requester's sockets receive this. On accept the
      // room:update right behind it flips this client into player mode.
      if (accepted) {
        setReqNotice("");
        if (source === "code") {
          // We were waiting OUTSIDE the room on a mid-game code join;
          // the server has seated us and attached this socket. The sync
          // fills in the full state + chat history.
          setJoinPending(false);
          setJoinDeclined(null);
          joinedRef.current = true;
          doSync();
        }
        toast(tRef.current("room.requestAccepted"), "success");
      } else if (source === "code") {
        setJoinPending(false);
        setJoinDeclined({ canWatch: Boolean(canWatch) });
        toast(tRef.current("room.requestDeclinedCode"), "error");
      } else {
        setReqNotice(tRef.current("room.requestDeclined"));
        toast(tRef.current("room.requestDeclined"), "error");
      }
    };
    sock.on("room:update", onUpdate);
    sock.on("game:spin", onSpin);
    sock.on("error:toast", onToast);
    sock.on("game:ended", onEnded);
    sock.on("room:kicked", onKicked);
    sock.on("room:closed", onClosed);
    sock.on("game:preview", onPreview);
    sock.on("game:preview-clear", onPreviewClear);
    sock.on("room:join-request", onJoinRequest);
    sock.on("room:join-decision", onJoinDecision);
    return () => {
      // Only an EXPLICIT Leave frees the seat immediately. A plain
      // unmount (navigating away, switching rooms, closing the tab)
      // keeps the membership: the server holds the seat through the
      // reconnect grace window, joining a different room detaches this
      // socket server-side, and room:sync restores us when we return.
      if (joinedRef.current && explicitLeaveRef.current) sock.emit("room:leave");
      joinedRef.current = false;
      if (syncRef.current === doSync) syncRef.current = null;
      sock.off("connect", onConnect);
      sock.off("room:update", onUpdate);
      sock.off("game:spin", onSpin);
      sock.off("error:toast", onToast);
      sock.off("game:ended", onEnded);
      sock.off("room:kicked", onKicked);
      sock.off("room:closed", onClosed);
      sock.off("game:preview", onPreview);
      sock.off("game:preview-clear", onPreviewClear);
      sock.off("room:join-request", onJoinRequest);
      sock.off("room:join-decision", onJoinDecision);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, code]);

  // Auto-sync safety net: when the tab becomes visible again (mobile
  // browsers throttle or kill background sockets), resync immediately —
  // and while in a room, poll the authoritative state every 20s so any
  // update missed between events self-heals without a manual reload.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const sock = getSocket();
      if (!sock.connected) {
        // Nudge an immediate reconnect; the connect handler resyncs.
        try { sock.connect(); } catch { /* already connecting */ }
      } else if (joinedRef.current) {
        syncRef.current?.();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    const id = setInterval(() => {
      if (document.visibilityState === "visible" && joinedRef.current) syncRef.current?.();
    }, 20000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(id);
    };
  }, []);

  // Remember the room we are in (reconnect feature): any live room state
  // for this route means we hold a seat or a spectator spot in it.
  useEffect(() => {
    if (room && room.code === code) saveLastRoom(code);
  }, [room, code]);

  // Reset per-turn local state whenever the game phase changes (new turn,
  // card dealt, submission reviewed...). Hooks stay above the returns below.
  const phaseKey = room?.game ? `${room.game.turnNumber}:${room.game.phase}` : "";
  const sfxSound = useStore((st) => st.sound);
  const sfxHaptics = useStore((st) => st.haptics);
  const lastPhaseRef = useRef("");
  useEffect(() => {
    const key = room?.status === "finished" ? "finished" : room?.game?.phase || "";
    if (key === lastPhaseRef.current) return;
    const prev = lastPhaseRef.current;
    lastPhaseRef.current = key;
    if (!prev) return; // do not play sounds when merely loading into a room
    if (key === "roundEnd") playFx("accept", { sound: sfxSound, haptics: sfxHaptics });
    if (key === "finished") playFx("win", { sound: sfxSound, haptics: sfxHaptics });
    if (key === "answering" && prev === "review") playFx("reject", { sound: sfxSound, haptics: sfxHaptics });
  }, [room?.status, room?.game?.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPreview(null);
    setCustomMedium(null);
    setAnyChoice(null);
    setAnswer("");
    setProofData("");
    updateProofImages([]);
    setSubmitSent(false);
  }, [phaseKey]);

  // State-derived spin trigger: the room state itself carries the spin
  // (phase "spinning" + monotonic spinId + spinTargetId), so synthesize the
  // spin event from it whenever the socket event was missed, arrived before
  // the bottle stage mounted, or we reconnected mid-spin. The bottle
  // components key their animation on spinId, so duplicates never re-spin.
  const stateSpinId = room?.game?.spinId || 0;
  const stateSpinPhase = room?.game?.phase;
  const stateSpinTarget = room?.game?.spinTargetId;
  useEffect(() => {
    if (!room?.game) {
      // New game in this room restarts spinId from 0 — forget the old high mark.
      lastSpinIdRef.current = 0;
      return;
    }
    if (stateSpinPhase === "spinning" && stateSpinTarget && stateSpinId > lastSpinIdRef.current) {
      lastSpinIdRef.current = stateSpinId;
      setSpinEvent({ targetId: stateSpinTarget, spinId: stateSpinId, at: Date.now() });
    }
  }, [room?.game, stateSpinPhase, stateSpinId, stateSpinTarget]);

  const stopStream = () => {
    if (recStreamRef.current) {
      recStreamRef.current.getTracks().forEach((tr) => tr.stop());
      recStreamRef.current = null;
    }
  };

  // NOTE: all hooks must stay above the conditional returns below,
  // otherwise React throws "Rendered more hooks than during the previous render".
  useEffect(() => () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try { recorderRef.current.stop(); } catch { /* noop */ }
    }
    stopStream();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user) return <AuthGuard><span /></AuthGuard>;
  const me = user;

  if (needPassword) {
    return (
      <div className="mx-auto max-w-sm py-16">
        <div className="card p-6">
          <h2 className="text-lg font-bold">{t("room.passwordTitle")}</h2>
          <p className="mt-1 text-sm text-red-400">{joinError}</p>
          <input type="password" className="input mt-4" placeholder={t("room.roomPassword")}
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <button className="btn-primary mt-4 w-full" onClick={() => socket && doEnter(socket, password)}>
            {t("room.joinRoom")}
          </button>
          <button className="btn-ghost mt-2 w-full" onClick={() => router.push("/")}>{t("room.back")}</button>
        </div>
      </div>
    );
  }

  if (joinError && !room) {
    return (
      <div className="mx-auto max-w-sm py-16 text-center">
        <div className="card p-6">
          <p className="text-red-400">{joinError}</p>
          <button className="btn-primary mt-4" onClick={() => router.push("/")}>{t("room.backDashboard")}</button>
        </div>
      </div>
    );
  }

  if (joinPending && !room) {
    // Mid-game code/invite join: our seat is a request the host must
    // approve. Wait here — the decision arrives as room:join-decision.
    return (
      <div className="mx-auto max-w-sm py-16">
        <div className="card p-6 text-center">
          <FiClock size={34} className="mx-auto text-primary" />
          <h2 className="mt-3 text-lg font-bold">{t("room.requestPending")}</h2>
          <p className="mt-2 text-sm text-muted">{t("room.joinPendingNote")}</p>
          <button className="btn-ghost mt-5 w-full" onClick={() => router.push("/")}>{t("room.back")}</button>
        </div>
      </div>
    );
  }

  if (joinDeclined && !room) {
    return (
      <div className="mx-auto max-w-sm py-16">
        <div className="card p-6 text-center">
          <p className="text-red-400">{t("room.requestDeclinedCode")}</p>
          {joinDeclined.canWatch && (
            <button
              className="btn-primary mt-4 w-full"
              onClick={() => {
                watchModeRef.current = true;
                setJoinDeclined(null);
                if (socket) doWatch(socket, password);
              }}
            >
              <FiEye /> {t("room.watchInstead")}
            </button>
          )}
          <button className="btn-ghost mt-2 w-full" onClick={() => router.push("/")}>{t("room.back")}</button>
        </div>
      </div>
    );
  }

  if (!room) {
    return <LoadingScreen />;
  }

  const g = room.game;
  const players = room.players;
  const active = players.filter((p) => !p.spectator);
  // Waiting players hold a seat but sit out the live turn (accepted
  // mid-game) — they are not part of this turn's bottle rotation.
  const bottlePlayers = active.filter((p) => !p.waiting);
  // The players panel lists the in-game players and the WAITING ones
  // in two distinct groups (see the panel below).
  const playingNow = bottlePlayers;
  const waitingPlayers = active.filter((p) => p.waiting);
  const nameOf = (p) => (p ? displayNameOf(p) : "");
  const mePlayer = players.find((p) => p.userId === me.id);
  const iAmSpectator = Boolean(mePlayer?.spectator);
  const iAmWaiting = Boolean(mePlayer?.waiting);
  const isHost = room.hostId === me.id;
  // Game-end winner (from the server summary when present, else the
  // top scorer) — drives the gold winner panel on the finished screen.
  const finalRows = summary?.summary || [...active].sort((a, b) => b.score - a.score);
  const winnerRow = finalRows.find((s) => s.userId === summary?.winnerId) || finalRows[0] || null;
  const iWon = Boolean(winnerRow) && winnerRow.userId === me.id;
  const joinRequests = room.joinRequests || [];
  const myRequestPending = iAmSpectator && joinRequests.some((r) => r.userId === me.id);
  const seatFree = active.length < room.settings.maxPlayers;
  const current = g?.currentPlayerId ? players.find((p) => p.userId === g.currentPlayerId) : null;
  const isMyTurn = g?.currentPlayerId === me.id;
  const phase = g?.phase;
  const reviewer = g?.reviewerId ? players.find((p) => p.userId === g.reviewerId) : null;
  const isReviewer = Boolean(g?.reviewerId) && g.reviewerId === me.id;
  // Base points an Accept would start from (mirrors server scoring:
  // easy 4 / medium 5 / hard 7, custom cards 5). Only ever displayed
  // while POINTS_ENABLED — with points off the Accept label is plain.
  const ACCEPT_BASE = { easy: 4, medium: 5, hard: 7 };
  const acceptBase = !g?.card || g.card.source === "custom" || !ACCEPT_BASE[g.card.difficulty]
    ? 5
    : ACCEPT_BASE[g.card.difficulty];
  // The type the floating card presents: the dealt card once it exists,
  // otherwise the type chosen for this turn (ribbon + corner index).
  const overlayCardType = g?.card?.type || g?.chosenType || null;
  // Answer voting: while the ballot is open ("voting") every seated
  // active player except the answerer votes 👍/👎; the dealer's final
  // call (the review panel below) unlocks at the "dealer" stage. The
  // vote state rides room state, so a reconnect restores the tally and
  // my own cast ballot (highlighted on the buttons).
  const vote = g?.vote || null;
  const voteStage = vote?.stage || null;
  const myVote = vote && me ? (vote.votes || {})[me.id] : undefined;
  const iCanVote = Boolean(vote) && voteStage === "voting" && Boolean(mePlayer)
    && !mePlayer.spectator && !mePlayer.waiting && !isMyTurn
    && Array.isArray(vote.eligible) && vote.eligible.includes(me.id);
  // Bottle-back dealer: the player the bottle's back selected at spin
  // time. Only they see the dealing panel; everyone else waits on them.
  const dealer = g?.dealerId ? players.find((p) => p.userId === g.dealerId) : null;
  const isDealer = Boolean(g?.dealerId) && g.dealerId === me.id;
  // Card reporting: any seated player except the dealer can report the
  // dealt card (the server re-validates membership, dealer and the
  // one-report-per-user rule). Spectators only watch, so no button.
  const reportTargetPlayer = reportTarget ? players.find((p) => p.userId === reportTarget) : null;
  const canReportCard = Boolean(g?.card?.reportKey) && Boolean(mePlayer) && !mePlayer.spectator && g.card.dealtById !== me.id;
  const cardReported = Boolean(g?.card?.reportKey) && reportedKeys.includes(g.card.reportKey);
  // The medium the sender required for the live card; the answerer's
  // effective submission format ("any" -> whatever they picked).
  const cardMedium = g?.card
    ? (g.card.answerMedium || (g.card.type === "truth" ? "text" : (g.card.proofType || "photo")))
    : "text";
  const subMedium = cardMedium === "any" ? anyChoice : cardMedium;
  const customMediumSel = customMedium ?? (g?.chosenType === "truth" ? "text" : "any");

  const copyInvite = async () => {
    const link = `${window.location.origin}/room/${room.code}`;
    try {
      await navigator.clipboard.writeText(link);
      toast(t("room.inviteCopied"), "success");
    } catch {
      toast(link, "info");
    }
  };

  const leave = () => {
    // Explicit leave: the unmount cleanup emits room:leave (freeing the
    // seat at once) and the stored last-room is cleared, so nothing
    // auto-re-enters this room afterwards.
    explicitLeaveRef.current = true;
    clearLastRoom();
    router.push("/");
  };

  // Ask the host for a seat while spectating (public rooms only — the
  // server enforces the same rules). Sending the request flips the banner
  // into its pending state via room.joinRequests in room state; the
  // host's decision arrives as room:join-decision. On accept, the
  // room:update that follows flips iAmSpectator off and the player joins
  // the rotation from the next turn.
  const requestJoin = () => {
    if (!socket || reqBusy) return;
    setReqBusy(true);
    setReqError("");
    setReqNotice("");
    socket.emit("room:request-join", {}, (res) => {
      setReqBusy(false);
      if (res?.ok) {
        toast(t("room.requestSent"), "success");
      } else {
        setReqError(res?.error || "Could not send the join request.");
        toast(res?.error || "Could not send the join request.", "error");
      }
    });
  };

  // Host-only: accept or decline a spectator's join request. The server
  // re-validates everything (host, pending request, free seat at accept
  // time) — a stale prompt just gets a clear error toast.
  const decideJoin = (userId, accept) => {
    if (!socket) return;
    socket.emit("room:join-decision", { userId, accept }, (res) => {
      if (!res?.ok) toast(res?.error || "Could not process that request.", "error");
    });
  };

  const closeRoom = () => {
    setShowCloseConfirm(false);
    // The server broadcasts room:closed to everyone (host included), which
    // shows the message and navigates back to the dashboard.
    socket?.emit("room:close", {}, () => {});
  };

  // Lobby settings editor (host only). Opens with the room's current
  // values; the password field starts blank — blank means "keep the
  // current password", and removing it is an explicit toggle (public
  // rooms only; a private room must always keep one).
  const openSettings = () => {
    const s = room.settings;
    setSettingsForm({
      name: room.name,
      visibility: room.isPublic ? "public" : "private",
      password: "",
      removePassword: false,
      mode: s.mode, language: s.language, difficulty: s.difficulty,
      maxPlayers: s.maxPlayers, turnTimerSec: s.turnTimerSec,
      skipLimit: s.skipLimit, winScore: s.winScore,
      categories: [...(s.categories || [])],
    });
    setSettingsError("");
    setShowSettings(true);
  };

  const saveSettings = () => {
    if (!socket || !settingsForm || settingsBusy) return;
    const f = settingsForm;
    // Client-side mirror of the server rules, for instant feedback.
    if (f.visibility === "private" && !f.password.trim() && (!room.hasPassword || f.removePassword)) {
      setSettingsError(t("dash.errPasswordRequired"));
      return;
    }
    if (f.maxPlayers < active.length) {
      setSettingsError(t("room.errMaxBelowCount", { n: active.length }));
      return;
    }
    setSettingsBusy(true);
    setSettingsError("");
    const payload = {
      name: f.name.trim(),
      settings: {
        mode: f.mode, language: f.language, difficulty: f.difficulty,
        categories: f.categories, maxPlayers: f.maxPlayers,
        turnTimerSec: f.turnTimerSec, skipLimit: f.skipLimit,
        winScore: f.winScore, isPublic: f.visibility === "public",
      },
    };
    if (f.password.trim()) payload.password = f.password;
    else if (f.removePassword) payload.password = "";
    socket.emit("room:update-settings", payload, (res) => {
      setSettingsBusy(false);
      if (res?.ok) {
        setShowSettings(false);
        toast(t("room.settingsSaved"), "success");
      } else if (res?.errorCode === "room-name-taken") {
        setSettingsError(t("dash.errNameTaken", { name: res.roomName }));
      } else if (res?.errorCode === "password-required") {
        setSettingsError(t("dash.errPasswordRequired"));
      } else if (res?.errorCode === "max-below-count") {
        setSettingsError(t("room.errMaxBelowCount", { n: res.playerCount }));
      } else {
        setSettingsError(res?.error || "Could not update the settings.");
      }
    });
  };

  const setSetting = (k) => (e) => {
    const v = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setSettingsForm((f) => ({ ...f, [k]: v }));
  };
  const toggleSettingCat = (c) =>
    setSettingsForm((f) => ({
      ...f,
      categories: f.categories.includes(c) ? f.categories.filter((x) => x !== c) : [...f.categories, c],
    }));

  const toggleRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recStreamRef.current = stream;
      const rec = new MediaRecorder(stream);
      recChunksRef.current = [];
      rec.ondataavailable = (e) => { if (e.data.size) recChunksRef.current.push(e.data); };
      rec.onstop = async () => {
        setRecording(false);
        stopStream();
        const blob = new Blob(recChunksRef.current, { type: rec.mimeType || "audio/webm" });
        try {
          setProofData(await readAsDataUrl(blob));
        } catch {
          toast(t("room.fileUnsupported"), "error");
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      toast(t("room.micDenied"), "error");
    }
  };

  /**
   * Handle picked proof files. Photos accept MULTIPLE files at once —
   * each is decoded/flattened by processImageFile and appended (up to
   * PROOF_PHOTO_MAX_ITEMS); a file that is too large, not an image, or
   * in a format the browser cannot decode (HEIC…) is rejected with its
   * own message and never becomes a black preview. Video/voice stay
   * single-file; videos are play-tested before being accepted.
   */
  const pickProofFiles = async (fileList, kind) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    if (kind === "photo") {
      for (const file of files) {
        if (proofImagesRef.current.length >= PROOF_PHOTO_MAX_ITEMS) {
          toast(t("room.tooManyPhotos", { max: PROOF_PHOTO_MAX_ITEMS }), "error");
          break;
        }
        if (file.size > MEDIA_MAX.photo) {
          toast(t("room.fileTooBig"), "error");
          continue;
        }
        if (file.type && !file.type.startsWith("image/")) {
          toast(t("room.fileUnsupported"), "error");
          continue;
        }
        try {
          const data = await processImageFile(file);
          updateProofImages([...proofImagesRef.current, data]);
        } catch (err) {
          toast(t(err && err.message === "toobig" ? "room.fileTooBig" : "room.fileUnsupported"), "error");
        }
      }
      return;
    }
    const file = files[0];
    if (file.size > (MEDIA_MAX[kind] || MEDIA_MAX.photo)) {
      toast(t("room.fileTooBig"), "error");
      return;
    }
    try {
      if (kind === "video") await validateVideoFile(file);
      setProofData(await readAsDataUrl(file));
    } catch {
      toast(t("room.fileUnsupported"), "error");
    }
  };

  const removeProofImage = (index) =>
    updateProofImages(proofImagesRef.current.filter((_, i) => i !== index));

  // Direct player report (players panel): preset reasons only, filed
  // over the socket so the server can validate room membership, the
  // spectator ban and the one-per-pair-per-game limit.
  const openPlayerReport = (userId) => {
    setReportTarget(userId);
    setReportReason("bad-behaviour");
  };

  const submitReport = () => {
    if (!socket || !reportTarget) return;
    const targetId = reportTarget;
    socket.emit("game:report-player", { targetId, reason: reportReason }, (res) => {
      if (res?.ok) {
        setReportedPlayers((list) => (list.includes(targetId) ? list : [...list, targetId]));
        setReportTarget(null);
        toast(t("room.reportPlayerDone"), "success");
      }
      // Failures also arrive as an error:toast from the server.
    });
  };

  const openCardReport = () => {
    if (!g?.card?.reportKey) return;
    setCardReportKey(g.card.reportKey);
    setCardReportReason("bad-behaviour");
  };

  const submitCardReport = () => {
    if (!socket || !cardReportKey) return;
    const key = cardReportKey;
    socket.emit("game:report-card", { reportKey: key, reason: cardReportReason }, (res) => {
      if (res?.ok) {
        setReportedKeys((keys) => (keys.includes(key) ? keys : [...keys, key]));
        setCardReportKey(null);
        toast(t("room.reportCardDone"), "success");
      }
      // Failures also arrive as an error:toast from the server.
    });
  };

  // The Report action shown under the dealt card (answer stage + review
  // board). Rendered only for players who may report; after a successful
  // report it collapses into a quiet "Reported" note.
  const cardReportAction = canReportCard ? (
    cardReported ? (
      <p className="mt-3 text-center text-xs text-muted">
        <FiFlag size={11} className="inline align-[-1px]" aria-hidden /> {t("room.reportedTag")}
      </p>
    ) : (
      <button
        type="button"
        onClick={openCardReport}
        className="btn-ghost mx-auto mt-3 flex px-3 py-1.5 text-xs text-muted hover:text-red-300"
      >
        <FiFlag size={12} aria-hidden /> {t("room.reportCard")}
      </button>
    )
  ) : null;

  // Card-focused phases (dealing / answering / review) leave the stage
  // card and render inside the floating overlay at the end of the room
  // shell: the room blurs behind and the card + that phase's controls
  // float centred. Spin and Truth/Dare choice keep the board visible.
  const cardFocusPhase = Boolean(g) && room.status === "playing"
    && (phase === "dealing" || phase === "answering" || phase === "review");
  const cardFocusUI = (
    <>
      {phase === "dealing" && (
        <div>
          {isMyTurn ? (
            <div>
              <LoadingCard type={g.chosenType} />
              {dealer && (
                <p className="mt-2 text-center text-sm text-muted">{t("room.dealerWillAsk", { name: nameOf(dealer) })}</p>
              )}
            </div>
          ) : iAmSpectator ? (
            <p className="text-center text-muted">{t("room.spectatorDealing", { name: nameOf(current) })}</p>
          ) : iAmWaiting ? (
            <p className="text-center text-muted">{t("room.waitingDealing")}</p>
          ) : !isDealer ? (
            <p className="text-center text-muted">{t("room.waitingDealer", { name: nameOf(dealer) })}</p>
          ) : (
            <div className="mx-auto max-w-md text-center">
              <p className="font-semibold">
                {t("room.dealTitle", {
                  name: nameOf(current),
                  type: g.chosenType === "truth" ? t("room.truth") : t("room.dare"),
                })}
              </p>
              {/* Custom card creation — TOP */}
              <textarea
                className="input mt-3"
                rows={2}
                maxLength={300}
                placeholder={g.chosenType === "truth" ? t("room.customPhTruth") : t("room.customPhDare")}
                value={customText}
                onChange={(e) => setCustomText(e.target.value)}
              />
              <div className="mt-2 flex flex-col items-center gap-1.5 text-sm">
                <span className="text-muted">{t("room.answerFormat")}:</span>
                <MediumSelector
                  value={customMediumSel}
                  onChange={setCustomMedium}
                  options={g.chosenType === "truth" ? TRUTH_MEDIUM_OPTIONS : MEDIUM_OPTIONS}
                />
              </div>
              <button
                onClick={() => {
                  socket.emit("game:deal-custom", { text: customText, medium: customMediumSel });
                  setCustomText("");
                }}
                disabled={customText.trim().length < 3}
                className="btn-secondary mt-2 w-full"
              >
                <FiSend /> {g.chosenType === "truth" ? t("room.sendQuestion") : t("room.sendTask")}
              </button>
              {/* Random card — BOTTOM: private preview, then send */}
              <div className="my-3 flex items-center gap-3 text-xs text-muted">
                <span className="h-px flex-1 bg-white/10" /> {t("room.orDivider")} <span className="h-px flex-1 bg-white/10" />
              </div>
              {preview ? (
                <div className="card-well text-left">
                  <p className="text-center text-xs font-bold text-muted">
                    {t("room.previewTitle")}
                  </p>
                  <p className="mt-2 text-center text-lg font-bold leading-snug">{preview.text}</p>
                  <p className="mt-1 text-center text-xs text-muted">
                    <TypeIcon type={preview.type} size={12} /> {preview.type === "truth" ? t("room.truth") : t("room.dare")}
                    {preview.category ? ` · ${preview.category}` : ""}
                  </p>
                  <CardMeta card={preview} className="mt-2" />
                  <p className="mt-2 text-center text-xs text-muted">{t("room.previewOnlyYou")}</p>
                  <div className="mt-3 flex flex-col items-center gap-1.5 text-sm">
                    <span className="text-muted">{t("room.answerFormat")}:</span>
                    <MediumSelector
                      value={previewMedium}
                      onChange={setPreviewMedium}
                      options={preview.type === "truth" ? TRUTH_MEDIUM_OPTIONS : MEDIUM_OPTIONS}
                    />
                  </div>
                  <div className="mt-3 flex gap-2">
                    <button onClick={() => socket.emit("game:preview-random")} className="btn-ghost flex-1">
                      {t("room.previewGenerateAgain")}
                    </button>
                    <button
                      onClick={() => { socket.emit("game:send-card", { medium: previewMedium }); setPreview(null); }}
                      className="btn-primary flex-1"
                    >
                      {t("room.sendCard")}
                    </button>
                  </div>
                </div>
              ) : (
                <button onClick={() => socket.emit("game:preview-random")} className="btn-primary w-full">
                  {t("room.previewGenerate")}
                </button>
              )}
              <p className="mt-2 whitespace-pre-line text-xs leading-5 text-muted">{t("room.dealerHint", { name: nameOf(current) })}</p>
            </div>
          )}
        </div>
      )}

      {phase === "answering" && g.card && (
        <motion.div
          initial={{ opacity: 0, y: 16, rotateX: -10 }}
          animate={{ opacity: 1, y: 0, rotateX: 0 }}
          transition={{ type: "spring", stiffness: 210, damping: 24 }}
          style={{ transformPerspective: 900 }}
          className="mx-auto max-w-lg"
        >
          <PlayingCard key={`${g.turnNumber}-${g.card.text}`} type={g.card.type}>
            <p className="text-xs font-bold text-muted">
              <TypeIcon type={g.card.type} size={12} /> {g.card.type === "truth" ? t("room.truth") : t("room.dare")} · {t("room.cardFor", { name: nameOf(current) })}
              {g.card.source === "custom" ? ` · ${t("room.customCard")}` : g.card.category ? ` · ${g.card.category}` : ""}
              {` · ${t(`medium.${cardMedium}`)}`}
            </p>
            <p className="mt-3 text-xl font-bold leading-snug">{g.card.text}</p>
            <CardMeta card={g.card} className="mt-4" />
          </PlayingCard>
          {cardReportAction}

          {isMyTurn ? (
            <div className="mt-4 space-y-3">
              {cardMedium === "any" && !subMedium && (
                <div className="space-y-2 text-center">
                  <p className="text-sm font-semibold">{t("room.pickMedium")}</p>
                  <MediumSelector
                    value=""
                    onChange={(m) => { setAnyChoice(m); setProofData(""); updateProofImages([]); }}
                    options={g.card.type === "truth" ? TRUTH_MEDIUM_OPTIONS : MEDIUM_OPTIONS}
                  />
                </div>
              )}
              {cardMedium === "any" && subMedium && (
                <div className="text-center">
                  <button
                    type="button"
                    className="btn-ghost px-3 py-1 text-xs"
                    onClick={() => { setAnyChoice(null); setProofData(""); updateProofImages([]); setAnswer(""); }}
                  >
                    {t("room.changeMedium")} · {t(`medium.${subMedium}`)}
                  </button>
                </div>
              )}
              {subMedium === "text" ? (
                <>
                  <textarea
                    className="input"
                    rows={3}
                    maxLength={1000}
                    placeholder={t("room.answerPh")}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                  />
                  <button
                    className="btn-primary w-full"
                    disabled={answer.trim().length < 1 || submitSent}
                    onClick={() => { socket.emit("game:answer", { text: answer }); setSubmitSent(true); }}
                  >
                    {t("room.submitAnswer")}
                  </button>
                  <p className="text-center text-xs text-muted">{t("room.goesToReview")}</p>
                </>
              ) : subMedium ? (
                <>
                  {subMedium === "photo" ? (
                    proofImages.length ? (
                      <div className="grid grid-cols-2 gap-2">
                        {proofImages.map((data, i) => (
                          <div key={i} className="relative">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={data} alt="" className="h-36 w-full rounded-xl object-cover" />
                            <button
                              type="button"
                              aria-label={t("room.removePhoto")}
                              className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/70 text-white transition hover:bg-black/90"
                              onClick={() => removeProofImage(i)}
                            >
                              <FiX size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-center text-sm text-muted">{t("room.proofPhotoHelp")}</p>
                    )
                  ) : proofData ? (
                    <ProofMedia data={proofData} mediaType={subMedium} />
                  ) : (
                    <p className="text-center text-sm text-muted">
                      {subMedium === "video" && t("room.proofVideoHelp")}
                      {subMedium === "voice" && t("room.proofVoiceHelp")}
                    </p>
                  )}
                  {subMedium === "photo" && (
                    <label className="btn-ghost w-full cursor-pointer">
                      <FiCamera /> {proofImages.length ? t("room.addPhotos") : t("room.uploadPhoto")}
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={(e) => { void pickProofFiles(e.target.files, "photo"); e.target.value = ""; }}
                      />
                    </label>
                  )}
                  {subMedium === "video" && (
                    <label className="btn-ghost w-full cursor-pointer">
                      <FiVideo /> {proofData ? t("room.changeVideo") : t("room.uploadVideo")}
                      <input
                        type="file"
                        accept="video/*"
                        className="hidden"
                        onChange={(e) => { void pickProofFiles(e.target.files, "video"); e.target.value = ""; }}
                      />
                    </label>
                  )}
                  {subMedium === "voice" && (
                    <>
                      <button
                        type="button"
                        onClick={() => void toggleRecording()}
                        className={`w-full ${recording ? "btn-accent" : "btn-ghost"}`}
                      >
                        <FiMic /> {recording ? t("room.recording") : proofData ? t("room.rerecord") : t("room.record")}
                      </button>
                      <label className="btn-ghost w-full cursor-pointer">
                        <FiUpload /> {t("room.uploadAudio")}
                        <input
                          type="file"
                          accept="audio/*"
                          className="hidden"
                          onChange={(e) => { void pickProofFiles(e.target.files, "voice"); e.target.value = ""; }}
                        />
                      </label>
                    </>
                  )}
                  <button
                    className="btn-accent w-full"
                    disabled={submitSent || (subMedium === "photo" ? proofImages.length === 0 : (!proofData || recording))}
                    onClick={() => {
                      // Do NOT clear the local proof here: if the server
                      // rejects the submission, the file must still be on
                      // screen for a retry (the old clear-on-tap made a
                      // rejected video vanish, looking exactly like
                      // "submit does nothing"). On success the phase
                      // change clears it via the phaseKey effect.
                      if (subMedium === "photo") {
                        socket.emit("game:proof", {
                          items: proofImages.map((data) => ({ data, mediaType: "photo" })),
                          mediaType: "photo",
                        });
                      } else {
                        socket.emit("game:proof", { data: proofData, mediaType: subMedium });
                      }
                      setSubmitSent(true);
                    }}
                  >
                    {t("room.submitProof")}
                  </button>
                  <p className="text-center text-xs text-muted">{t("room.goesToReview")}</p>
                </>
              ) : null}
              <button
                className="btn-ghost w-full text-muted"
                onClick={() => socket.emit("game:skip")}
                disabled={(mePlayer?.skipsUsed || 0) >= room.settings.skipLimit}
              >
                <FiSkipForward /> {t("room.skip", { used: mePlayer?.skipsUsed || 0, limit: room.settings.skipLimit })}
              </button>
            </div>
          ) : (
            <p className="mt-4 text-center text-sm text-muted">
              {cardMedium === "text"
                ? t("room.waitingAnswer", { name: nameOf(current) })
                : t("room.waitingProof", { name: nameOf(current) })}
            </p>
          )}
          {isHost && !isMyTurn && current && !current.connected && (
            <button className="btn-ghost mt-3 w-full text-sm" onClick={() => socket.emit("game:force-skip")}>
              {t("room.skipDisconnected")}
            </button>
          )}
        </motion.div>
      )}

      {phase === "review" && g.card && g.submission && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 24 }}
          className="mx-auto max-w-lg"
        >
          <div className="card-board">
            <p className="text-center text-xs font-bold uppercase tracking-[.14em] text-primary">
              {t("room.answerBoard")}
            </p>
            <p className="mt-2 text-center text-sm text-muted">
              <TypeIcon type={g.card.type} size={13} /> {g.card.type === "truth" ? t("room.truth") : t("room.dare")} · {t("room.cardFor", { name: nameOf(current) })}
            </p>
            <p className="mt-2 text-center text-lg font-bold leading-snug">{g.card.text}</p>
            <p className="mt-2 text-center text-xs font-semibold text-primary/90">
              {t("room.submissionMedium", {
                medium: t(`medium.${g.submission.kind === "answer" ? "text" : (g.submission.mediaType || "photo")}`),
              })}
            </p>
            <div className="card-well mt-5">
              <p className="mb-2 text-center text-xs font-semibold text-muted">
                {g.submission.kind === "answer"
                  ? t("room.submittedAnswer", { name: nameOf(current) })
                  : t("room.submittedProof", { name: nameOf(current) })}
              </p>
              {g.submission.kind === "answer" ? (
                <p className="whitespace-pre-wrap text-center text-2xl font-bold leading-relaxed">
                  {g.submission.text}
                </p>
              ) : (
                <ProofGallery items={g.submission.items} data={g.submission.data} mediaType={g.submission.mediaType || "photo"} />
              )}
            </div>
            {vote && voteStage === "voting" ? (
              <div className="mt-5">
                <p className="mb-3 text-center text-sm text-muted">{t("room.votePrompt")}</p>
                <p className="tnum text-center text-2xl font-extrabold tracking-wide">
                  👍 {vote.yes || 0}
                  <span className="mx-2 text-base text-muted">·</span>
                  👎 {vote.no || 0}
                </p>
                {(vote.pendingCount || 0) > 0 && (
                  <p className="mt-1 text-center text-xs text-muted">
                    {t("room.voteStillWaiting", { count: vote.pendingCount })}
                  </p>
                )}
                {iCanVote ? (
                  <div className="mt-4 flex gap-3">
                    <button
                      onClick={() => socket.emit("game:vote", { accept: true })}
                      className={`flex-1 py-3 text-lg ${myVote === "yes" ? "btn-primary" : "btn-ghost"}`}
                    >
                      {t("room.voteYes")}
                    </button>
                    <button
                      onClick={() => socket.emit("game:vote", { accept: false })}
                      className={`flex-1 py-3 text-lg ${myVote === "no" ? "btn-accent" : "btn-ghost"}`}
                    >
                      {t("room.voteNo")}
                    </button>
                  </div>
                ) : (
                  <p className="mt-4 text-center text-sm text-muted">
                    {isMyTurn ? t("room.voteWaitingYours") : t("room.voteWaiting")}
                  </p>
                )}
              </div>
            ) : (
              <>
                {vote && vote.outcome && (
                  <p className={`mt-5 text-center text-sm font-semibold ${vote.outcome === "majority-yes" ? "text-emerald-300" : "text-amber-300"}`}>
                    {vote.outcome === "majority-yes"
                      ? t("room.voteAccepted", { name: nameOf(reviewer) })
                      : t("room.voteTied", { name: nameOf(reviewer) })}
                  </p>
                )}
                {isReviewer ? (
                  <div className="mt-5">
                    <p className="mb-3 text-center text-sm text-muted">{t("room.reviewPrompt")}</p>
                    <div className="flex gap-3">
                      <button
                        onClick={() => socket.emit("game:review", { accept: true })}
                        className="btn-primary flex-1 py-3"
                      >
                        {t("room.accept")}{POINTS_ENABLED && <> (+{acceptBase})</>}
                      </button>
                      <button
                        onClick={() => socket.emit("game:review", { accept: false })}
                        className="btn-accent flex-1 py-3"
                      >
                        {t("room.reject")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-5 text-center text-sm text-muted">
                    {isMyTurn
                      ? t("room.reviewYouWaiting")
                      : vote
                        ? t("room.voteFinalWaiting", { name: nameOf(reviewer) })
                        : t("room.reviewWaiting", { name: nameOf(reviewer) })}
                  </p>
                )}
              </>
            )}
            {cardReportAction}
          </div>
        </motion.div>
      )}
    </>
  );
  return (
    <div className="room-shell relative">
      {/* floating reactions (own component + state — see FloatingReactions) */}
      <FloatingReactions socket={socket} />

      <div className="room-glass mb-4 p-4 sm:p-5">
        <div className="flex items-start gap-3.5 sm:gap-4">
          <RoomArtTile />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-extrabold sm:text-2xl">{room.name}</h1>
              {room.isPublic ? (
                <span className="pill-public"><FiGlobe size={11} aria-hidden /> {t("room.publicRoom")}</span>
              ) : (
                <span className="pill-private"><FiLock size={11} aria-hidden /> {t("room.privateRoom")}</span>
              )}
              <button onClick={copyInvite} className="room-code-chip ml-auto" title={t("room.invite")}>
                <FiCopy size={12} aria-hidden /> Room: #{room.code}
              </button>
            </div>
            <p className="mt-1.5 text-sm text-muted">
              Room <span className="font-mono font-bold text-fuchsia-300">{room.code}</span> · {t(`mode.${room.settings.mode}`)}
              {room.settings.mode === "adult" && <span className="badge-18 ml-1.5 align-middle">18+</span>} ·{" "}
              {room.settings.language === "bn" ? "বাংলা" : room.settings.language === "en" ? "English" : "BN + EN"}
              {/* The "first to N" target only exists while points are on. */}
              {POINTS_ENABLED && <> · {t("room.firstTo", { n: room.settings.winScore })}</>}
              {(room.spectatorCount || 0) > 0 && <> · <FiEye size={13} className="inline align-[-2px]" /> {t("room.watchingCount", { n: room.spectatorCount })}</>}
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button onClick={copyInvite} className="btn-invite flex-1 basis-24 px-2 text-[.82rem]"><FiUserPlus size={15} aria-hidden /> {t("room.invite")}</button>
          {isHost && room.status === "playing" && (
            g?.paused
              ? <button onClick={() => socket.emit("game:resume")} className="btn-invite flex-1 basis-24 px-2 text-[.82rem]"><FiPlay /> {t("room.resume")}</button>
              : <button onClick={() => socket.emit("game:pause")} className="btn-close-dark flex-1 basis-24 px-2 text-[.82rem]"><FiPause /> {t("room.pause")}</button>
          )}
          {/* Host ends the game manually — with points off this (or
              closing the room) is how a game ends; there is no target. */}
          {isHost && room.status === "playing" && (
            <button onClick={() => socket.emit("game:end")} className="btn-close-dark flex-1 basis-24 px-2 text-[.82rem]"><FiStopCircle size={15} aria-hidden /> {t("room.endGame")}</button>
          )}
          {isHost && (
            <button onClick={() => setShowCloseConfirm(true)} className="btn-close-dark flex-1 basis-24 px-2 text-[.82rem]"><FiXCircle size={15} aria-hidden /> {t("room.closeRoom")}</button>
          )}
          <button onClick={leave} className="btn-leave flex-1 basis-24 px-2 text-[.82rem]"><FiLogOut size={15} aria-hidden /> {t("room.leave")}</button>
        </div>
      </div>

      {iAmSpectator && (
        <div className="mb-4 rounded-xl border border-secondary/25 bg-secondary/[.07] px-4 py-3 text-sm text-[#D8F2FF]">
          <div className="flex flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1">
              {t("room.watchingBanner")}{" "}
              {room.isPublic && seatFree
                ? <span className="text-white">{t("room.seatFree")}</span>
                : room.isPublic
                  ? <span>{t("room.gameFullNote")}</span>
                  : null}
            </p>
            {room.isPublic && seatFree && (
              myRequestPending ? (
                <span className="inline-flex max-w-full items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white">
                  <FiClock size={14} className="shrink-0" /> <span className="min-w-0">{t("room.requestPending")}</span>
                </span>
              ) : (
                <button onClick={requestJoin} disabled={reqBusy} className="btn-primary shrink-0 px-4 py-2 text-sm">
                  <FiSend /> {t("room.requestJoin")}
                </button>
              )
            )}
          </div>
          {reqNotice && <p className="mt-2 text-xs text-amber-300">{reqNotice}</p>}
          {reqError && <p className="mt-2 text-xs text-red-300">{reqError}</p>}
        </div>
      )}

      {iAmWaiting && room.status === "playing" && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/[.07] px-4 py-3 text-sm text-white">
          <FiClock size={15} className="shrink-0 text-primary" />
          <p>{t("room.waitingNotice")}</p>
        </div>
      )}

      {isHost && joinRequests.length > 0 && (
        <div className="mb-4 rounded-xl border border-primary/30 bg-primary/[.07] px-4 py-3">
          <p className="text-sm font-bold">{t("room.joinRequestsTitle")}</p>
          <div className="mt-2 space-y-2">
            {joinRequests.map((r) => (
              <div key={r.userId} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar user={r} size={28} />
                  <p className="min-w-0 text-sm">{t(r.source === "code" ? "room.joinRequestFromCode" : "room.joinRequestFrom", { name: displayNameOf(r) })}</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => decideJoin(r.userId, true)} className="btn-primary shrink-0 px-3 py-1.5 text-sm">
                    <FiCheck /> {t("room.joinAccept")}
                  </button>
                  <button onClick={() => decideJoin(r.userId, false)} className="btn-ghost shrink-0 px-3 py-1.5 text-sm text-red-300">
                    <FiX /> {t("room.joinDecline")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="room-layout">
        <div className="room-stage-col">
          <div className="card relative p-3 sm:p-5">
            {g?.paused && (
              <div className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-black/70">
                <p className="text-lg font-bold">{t("room.paused")}</p>
              </div>
            )}

            {room.status === "lobby" && (
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <FiUsers size={22} className="text-fuchsia-300" aria-hidden />
                  <h2 className="text-xl font-extrabold">{t("room.lobby")}</h2>
                  <span className="players-count-dot ml-auto">
                    <span className="dot" aria-hidden />
                    {t("room.playersCount", { n: active.length, max: room.settings.maxPlayers })}
                  </span>
                </div>
                <p className="mt-2.5 text-sm text-[#ddd0f5]">
                  <span aria-hidden>🚀</span> {t("room.lobbyDesc")}
                </p>
                <p className="mt-1 text-sm text-muted">
                  <span aria-hidden>🦋</span>{" "}
                  {t("room.lobbyMeta", {
                    mode: t(`mode.${room.settings.mode}`),
                    max: room.settings.maxPlayers,
                    skip: room.settings.skipLimit,
                    timer: room.settings.turnTimerSec > 0 ? t("room.timerFrag", { sec: room.settings.turnTimerSec }) : "",
                  })}
                  {POINTS_ENABLED && t("room.lobbyWin", { win: room.settings.winScore })}
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {players.map((p) => (
                    <div key={p.userId} className="lobby-player-row">
                      <span className="avatar-crown">
                        <Avatar user={p} size={44} />
                        {p.isHost && <CrownMark size={22} className="avatar-crown-ic" />}
                      </span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 truncate text-sm font-semibold">
                          <span className="truncate">{displayNameOf(p)}</span>
                          {p.userId === me.id && <span className="text-muted">{t("room.you")}</span>}
                          {p.isHost && <span className="rounded bg-primary/25 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-primary">{t("room.host")}</span>}
                          {p.spectator && <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px]">{t("room.spectator")}</span>}
                        </p>
                        <p className="mt-1">
                          {!p.connected ? (
                            <span className="idle-chip">{t("room.offline")}</span>
                          ) : p.ready ? (
                            <span className="ready-chip"><FiCheck size={12} aria-hidden /> {t("room.ready").replace("✅ ", "")}</span>
                          ) : (
                            <span className="idle-chip">{t("room.notReady")}</span>
                          )}
                        </p>
                      </div>
                      {isHost && p.userId !== me.id && (
                        <div className="ml-auto flex gap-1">
                          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => socket.emit("room:transfer-host", { userId: p.userId })}>{t("room.makeHost")}</button>
                          <button className="btn-ghost px-2 py-1 text-xs text-red-300" onClick={() => socket.emit("room:kick", { userId: p.userId })}>{t("room.kick")}</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                  {!isHost && mePlayer && !mePlayer.spectator && (
                    <button
                      onClick={() => socket.emit("room:ready", { ready: !mePlayer.ready })}
                      className={mePlayer.ready ? "btn-settings-outline flex-1" : "btn-start-game flex-1"}
                    >
                      {mePlayer.ready ? <><FiX /> {t("room.notReady")}</> : <><FiCheck /> {t("room.imReady")}</>}
                    </button>
                  )}
                  {isHost && (
                    <button
                      onClick={() => socket.emit("game:start")}
                      className="btn-start-game flex-1"
                      disabled={active.length < room.settings.minPlayers}
                    >
                      <FiPlay /> {t("room.startGame", { ready: active.filter((p) => p.ready).length, total: active.length })}
                    </button>
                  )}
                  {isHost && (
                    <button onClick={openSettings} className="btn-settings-outline">
                      <FiSettings /> {t("room.settingsBtn")}
                    </button>
                  )}
                </div>

                {isHost && showSettings && settingsForm && (
                  <div className="mt-5 rounded-2xl border border-white/10 bg-black/20 p-4">
                    <h3 className="font-bold">{t("room.settingsTitle")}</h3>
                    <div className="mt-4 grid gap-4 sm:grid-cols-2">
                      <ModeGrid
                        mode={settingsForm.mode}
                        difficulty={settingsForm.difficulty}
                        onPick={(p) => setSettingsForm((f) => ({ ...f, mode: p.mode, difficulty: p.difficulty }))}
                      />
                      <div>
                        <label className="label">{t("dash.roomName")}</label>
                        <input className="input" maxLength={60} value={settingsForm.name} onChange={setSetting("name")} />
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
                              aria-pressed={settingsForm.visibility === value}
                              onClick={() => setSettingsForm((f) => ({ ...f, visibility: value }))}
                              className={`flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 text-sm font-semibold transition-colors ${
                                settingsForm.visibility === value ? "bg-primary text-[#2A1500]" : "text-muted hover:text-white"
                              }`}
                            >
                              <Icon size={15} /> {label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="label">{settingsForm.visibility === "private" ? t("dash.passwordReq") : t("dash.passwordOpt")}</label>
                        <input
                          className="input" type="password" maxLength={40}
                          placeholder={room.hasPassword ? t("room.passwordKeepPh") : t("room.passwordNewPh")}
                          value={settingsForm.password}
                          onChange={(e) => setSettingsForm((f) => ({ ...f, password: e.target.value }))}
                        />
                        {room.hasPassword && <p className="mt-1 text-xs text-muted">{t("room.passwordIsSet")}</p>}
                        {room.hasPassword && settingsForm.visibility === "public" && (
                          <label className="mt-2 flex items-center gap-2 text-sm text-muted">
                            <input
                              type="checkbox"
                              checked={settingsForm.removePassword}
                              onChange={(e) => setSettingsForm((f) => ({ ...f, removePassword: e.target.checked }))}
                            />
                            {t("room.removePassword")}
                          </label>
                        )}
                      </div>
                      <div>
                        <label className="label">{t("dash.mode")}</label>
                        <CustomSelect value={settingsForm.mode} onChange={(v) => setSettingsForm((f) => ({ ...f, mode: v }))}
                          options={SETTING_MODES.map((m) => ({ value: m, label: m === "adult" ? `${t("mode.adult")} · 18+` : t(`mode.${m}`) }))} />
                      </div>
                      <div>
                        <label className="label">{t("dash.maxPlayers")}</label>
                        <NumberField min={Math.max(2, active.length)} max={12} value={settingsForm.maxPlayers} onCommit={(n) => setSettingsForm((f) => ({ ...f, maxPlayers: n }))} />
                      </div>
                      <div>
                        <label className="label">{t("dash.language")}</label>
                        <CustomSelect value={settingsForm.language} onChange={(v) => setSettingsForm((f) => ({ ...f, language: v }))}
                          options={[
                            { value: "mixed", label: t("langOpt.mixed") },
                            { value: "en", label: t("langOpt.en") },
                            { value: "bn", label: t("langOpt.bn") },
                          ]} />
                      </div>
                      <div>
                        <label className="label">{t("dash.difficulty")}</label>
                        <CustomSelect value={settingsForm.difficulty} onChange={(v) => setSettingsForm((f) => ({ ...f, difficulty: v }))}
                          options={[
                            { value: "mixed", label: t("diff.mixed") },
                            { value: "easy", label: t("diff.easy") },
                            { value: "medium", label: t("diff.medium") },
                            { value: "hard", label: t("diff.hard") },
                          ]} />
                      </div>
                      <div>
                        <label className="label">{t("dash.turnTimer")}</label>
                        <NumberField min={0} max={300} step={15} value={settingsForm.turnTimerSec} onCommit={(n) => setSettingsForm((f) => ({ ...f, turnTimerSec: n }))} />
                      </div>
                      <div>
                        <label className="label">{t("dash.skipLimit")}</label>
                        <NumberField min={0} max={10} value={settingsForm.skipLimit} onCommit={(n) => setSettingsForm((f) => ({ ...f, skipLimit: n }))} />
                      </div>
                      {/* Points-to-win only exists while points are on. */}
                      {POINTS_ENABLED && (
                        <div>
                          <label className="label">{t("dash.pointsToWin")}</label>
                          <CustomSelect value={settingsForm.winScore} onChange={(v) => setSettingsForm((f) => ({ ...f, winScore: v }))}
                            options={[25, 50, 75, 100].map((n) => ({ value: n, label: String(n) }))} />
                        </div>
                      )}
                    </div>
                    {settingsForm.mode === "custom" && (
                      <div className="mt-4">
                        <label className="label">{t("dash.categories")}</label>
                        <div className="flex flex-wrap gap-2">
                          {SETTING_CATEGORIES.map((c) => (
                            <button key={c} type="button" onClick={() => toggleSettingCat(c)}
                              aria-pressed={settingsForm.categories.includes(c)}
                              className={`rounded-full px-3.5 py-2 text-sm capitalize transition-all duration-200 ease-out active:scale-95 ${settingsForm.categories.includes(c) ? "bg-primary font-bold text-[#2A1500]" : "bg-white/5 text-muted hover:bg-white/10 hover:text-white"}`}>
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {settingsError && <p className="mt-3 text-sm text-rose-300">{settingsError}</p>}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button onClick={saveSettings} disabled={settingsBusy} className="btn-primary">{t("room.settingsSave")}</button>
                      <button onClick={() => setShowSettings(false)} className="btn-ghost">{t("room.cancel")}</button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {room.status === "playing" && g && (
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="text-muted">{t("room.turn", { n: g.turnNumber })}</span>
                  {(phase === "answering" || (phase === "review" && voteStage === "voting")) && (
                    <TurnCountdown deadline={g.deadline} />
                  )}
                  <span className="text-muted">
                    {phase === "awaitingSpin" && t("room.awaitingSpin")}
                    {phase === "spinning" && t("room.spinning")}
                    {phase === "chooseType" && t("room.choosingPhase", { name: nameOf(current) })}
                    {phase === "dealing" && t("room.dealingPhase")}
                    {phase === "answering" && (g.card?.type === "truth"
                      ? t("room.onTruth", { name: nameOf(current) })
                      : t("room.onDare", { name: nameOf(current) }))}
                    {phase === "review" && (voteStage === "voting"
                      ? t("room.votePhase", { name: nameOf(current) })
                      : t("room.reviewPhase", { name: nameOf(current) }))}
                    {phase === "roundEnd" && t("room.roundComplete")}
                  </span>
                </div>

                {(phase === "awaitingSpin" || phase === "spinning") && (
                  <div className="mb-1 text-center">
                    <h2 className="spin-title">{t("room.spinTitle")}</h2>
                    <p className="spin-sub">{t("room.spinSub")}</p>
                  </div>
                )}

                {(phase === "awaitingSpin" || phase === "spinning" || phase === "chooseType" || phase === "dealing") && (
                  <div className={`spin-board${phase === "spinning" ? " is-spinning" : ""}${phase === "chooseType" ? " is-selected" : ""}`}>
                    <div className="spin-board-disc" aria-hidden>
                      <span className="spin-ring spin-ring--1" />
                      <span className="spin-ring spin-ring--2" />
                      <span className="spin-ring spin-ring--3" />
                    </div>
                    <span className="spin-orbit spin-orbit--1" aria-hidden><i /></span>
                    <span className="spin-orbit spin-orbit--2" aria-hidden><i /></span>
                    <div className="bottle-pedestal spin-board-stage">
                      {/* During "spinning" the target/dealer ids are withheld
                          from the board entirely: the seat marks are the
                          reveal, and they land only when the spin ends
                          (the phase flips to chooseType). Bottle2D also
                          suppresses the marks while its animation runs. */}
                      <Bottle players={bottlePlayers} spinEvent={spinEvent} currentPlayerId={phase === "spinning" ? null : (g.currentPlayerId || g.spinTargetId)} dealerId={phase === "spinning" ? null : (g.dealerId || null)} />
                    </div>
                    {phase === "chooseType" && current && (
                      <div className="spin-callout" role="status">
                        <Avatar user={current} size={30} />
                        <span>{t("room.choseCallout", { name: nameOf(current) })}</span>
                        {dealer && (
                          <span className="spin-callout-dealer">{t("room.dealerWillAsk", { name: nameOf(dealer) })}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {phase === "awaitingSpin" && (
                  <div className="mt-4 text-center">
                    {isHost ? (
                      <button onClick={() => socket.emit("game:spin")} className="btn-spin px-10 py-3.5 text-lg">
                        <FiRotateCw /> {t("room.spinNow")}
                      </button>
                    ) : (
                      <p className="text-muted">{t("room.waitingSpin")}</p>
                    )}
                  </div>
                )}

                {phase === "chooseType" && (
                  <div className="mt-4 text-center">
                    {isMyTurn ? (
                      <>
                        <p className="mb-4 font-semibold">{t("room.pickedYou")}</p>
                        <div className="choice-orbs">
                          <button onClick={() => socket.emit("game:choose-type", { type: "truth" })} className="choice-orb choice-orb--truth" aria-label={t("room.truth")}><FiMessageCircle size={30} /> {t("room.truth")}</button>
                          <button onClick={() => socket.emit("game:choose-type", { type: "dare" })} className="choice-orb choice-orb--dare" aria-label={t("room.dare")}><FiZap size={30} /> {t("room.dare")}</button>
                        </div>
                      </>
                    ) : (
                      <p className="text-muted">{t("room.choosingWait", { name: nameOf(current) })}</p>
                    )}
                  </div>
                )}


                {phase === "roundEnd" && (
                  <div className="mx-auto max-w-lg text-center">
                    {/* Points on: the award breakdown panel. Points off: a
                        plain friendly result line — no numbers at all. */}
                    {POINTS_ENABLED ? (
                      <AwardPanel award={g.lastAward} />
                    ) : g.lastAward ? (
                      <p className="mb-3 text-lg font-bold">
                        {g.lastAward.outcome === "completed"
                          ? t("room.roundAccepted", { name: displayNameOf(g.lastAward) })
                          : t("room.roundSkipped", { name: displayNameOf(g.lastAward) })}
                      </p>
                    ) : null}
                    {g.lastAnswer && (
                      <div className="rounded-2xl bg-secondary/10 p-4">
                        <p className="text-sm text-muted">{t("room.answeredLabel", { name: displayNameOf(g.lastAnswer) })}</p>
                        <p className="mt-1 font-medium">{g.lastAnswer.text}</p>
                      </div>
                    )}
                    {g.lastProof && (
                      <div className="mt-3 rounded-2xl bg-accent/10 p-4">
                        <p className="text-sm text-muted">{t("room.proofLabel", { name: displayNameOf(g.lastProof) })}</p>
                        <div className="mt-2">
                          <ProofGallery items={g.lastProof.items} data={g.lastProof.image} mediaType={g.lastProof.mediaType || "photo"} />
                        </div>
                      </div>
                    )}
                    <p className="mt-4 text-sm text-muted">{t("room.nextSpin")}</p>
                  </div>
                )}
              </div>
            )}

            {room.status === "finished" && (
              <div className="text-center">
                <Confetti />
                <div className="winner-panel">
                  {POINTS_ENABLED && (
                    <motion.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="winner-trophy">
                      <TrophyIcon size={52} />
                    </motion.div>
                  )}
                  <h2 className="winner-title">
                    {/* Points off: no winner — just a friendly goodbye. */}
                    {!POINTS_ENABLED
                      ? t("room.gameOverThanks")
                      : summary?.winnerId
                        ? (iWon
                          ? t("room.youWin")
                          : t("room.wins", { name: nameOf(players.find((p) => p.userId === summary.winnerId)) || "Someone" }))
                        : t("room.gameOver")}
                  </h2>
                  {POINTS_ENABLED && winnerRow && (
                    <div className="winner-bonuses">
                      <span className="winner-bonus"><FiStar size={14} aria-hidden /> {winnerRow.score} {t("room.pts")}</span>
                      <span className="winner-bonus"><FiMessageCircle size={14} aria-hidden /> {winnerRow.truths} {t("room.truth")}</span>
                      <span className="winner-bonus"><FiZap size={14} aria-hidden /> {winnerRow.dares} {t("room.dare")}</span>
                    </div>
                  )}
                </div>
                <div className="mx-auto mt-5 max-w-md space-y-2 text-left">
                  {(summary?.summary || (POINTS_ENABLED ? [...active].sort((a, b) => b.score - a.score) : active)).map((s, i) => (
                    <div key={s.userId} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-4 py-2">
                      {POINTS_ENABLED && <span className="w-6 font-bold text-muted">#{i + 1}</span>}
                      <span className="font-semibold">{displayNameOf(s)}</span>
                      <span className="tnum ml-auto text-sm text-muted">
                        <FiMessageCircle size={12} className="inline align-[-2px]" /> {s.truths} · <FiZap size={12} className="inline align-[-2px]" /> {s.dares} · <FiSkipForward size={12} className="inline align-[-2px]" /> {s.skips}{POINTS_ENABLED && <> · <b className="text-white">{s.score} {t("room.pts")}</b></>}
                      </span>
                    </div>
                  ))}
                </div>
                {summary?.titles?.length > 0 && (
                  <div className="mx-auto mt-5 max-w-md text-left">
                    <p className="eyebrow mb-2">{t("title.heading")}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {summary.titles.map((ti) => (
                        <div key={ti.key} className="title-chip">
                          <span className="text-primary" aria-hidden>
                            {ti.key === "truthKing" ? <FiMessageCircle size={18} /> : ti.key === "daredevil" ? <FiZap size={18} /> : ti.key === "streaker" ? <FiTrendingUp size={18} /> : <FiTarget size={18} />}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-xs text-muted">{t(`title.${ti.key}`)}</span>
                            <span className="block truncate text-sm font-semibold">
                              {nameOf(players.find((p) => p.userId === ti.userId)) || "—"}
                            </span>
                          </span>
                          <span className="ml-auto text-sm font-bold text-primary">{ti.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {g?.history?.length > 0 && (
                  <details className="mx-auto mt-5 max-w-md text-left">
                    <summary className="cursor-pointer text-sm font-semibold text-muted">{t("room.turnHistory", { n: g.history.length })}</summary>
                    <div className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1">
                      {g.history.map((h, i) => (
                        <p key={i} className="rounded-lg bg-white/[0.03] px-3 py-1.5 text-xs">
                          #{h.turnNumber} {displayNameOf(h)} · <TypeIcon type={h.type} size={11} /> {h.cardText}
                          {h.answer && <span className="block text-muted">→ {h.answer}</span>}
                          <span className="text-muted"> · {h.outcome} {h.points ? `(${h.points > 0 ? "+" : ""}${h.points})` : ""}</span>
                        </p>
                      ))}
                    </div>
                  </details>
                )}
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  {isHost && (
                    <button onClick={() => { setSummary(null); socket.emit("game:back-to-lobby"); }} className="btn-primary btn-gold">
                      <FiRotateCw /> {t("room.playAgain")}
                    </button>
                  )}
                  <button onClick={() => router.push("/")} className="btn-ghost">
                    <FiHome /> {t("room.backHome")}
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>

        <aside className="room-players-col space-y-4">
          {/* players panel: reactions + scoreboard */}
          <div className="card p-4">
            <div className="mb-3 flex items-center gap-2">
              <FiUsers size={16} className="text-primary" aria-hidden />
              <h3 className="font-bold">{t("room.playersTitle")} <span className="font-semibold text-muted">({active.length}/{room.settings.maxPlayers})</span></h3>
              {room.status === "playing" && (
                <span className="ml-auto inline-flex items-center gap-1.5 rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-red-400" />{t("watch.live")}
                </span>
              )}
            </div>
            {!iAmSpectator && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-muted">{t("room.react")}</span>
                {REACTIONS.map((e) => (
                  <button key={e} onClick={() => socket.emit("game:react", { emoji: e })}
                    className="reaction-btn grid place-items-center rounded-full transition-all duration-200 ease-out">
                    {e}
                  </button>
                ))}
              </div>
            )}
            <motion.div layout className="mt-4 space-y-2">
              {/* Points on: ranked by score. Points off: plain player
                  list in seat order — names, status and turn/dealer
                  markers only, no ranks, bars or numbers. WAITING
                  players (seated mid-game) are NOT mixed into this
                  list — they get their own section below, so the list,
                  the seat count and the chat all tell the same story. */}
              {(POINTS_ENABLED ? [...playingNow].sort((a, b) => b.score - a.score) : playingNow).map((p, rank) => (
                <motion.div
                  layout
                  transition={{ type: "spring", stiffness: 380, damping: 34 }}
                  key={p.userId}
                  className={`score-row ${POINTS_ENABLED && rank === 0 && p.score > 0 ? "is-leader" : ""} ${p.userId === g?.currentPlayerId ? "is-turn" : ""}`}
                >
                  {POINTS_ENABLED && (
                    <span className={`tnum w-5 text-center text-xs font-bold ${rank === 0 && p.score > 0 ? "text-primary" : "text-muted"}`}>
                      {rank + 1}
                    </span>
                  )}
                  <span className="relative shrink-0">
                    <Avatar user={p} size={30} />
                    {p.connected && (
                      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#1c0742] bg-green-400" aria-hidden />
                    )}
                  </span>
                  <span className="w-24 truncate text-sm font-medium sm:w-28">
                    {displayNameOf(p)}
                    {p.userId === room.hostId && <FaCrown size={12} className="ml-1 inline align-[-1px] text-amber-300" aria-label={t("room.host")} />}
                    {!p.connected && <span className="text-xs text-red-400"> {t("room.offlineTag")}</span>}
                  </span>
                  {p.waiting && (
                    <span className="shrink-0 rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-bold text-primary">{t("room.waitingTag")}</span>
                  )}
                  {!POINTS_ENABLED && <span className="flex-1" aria-hidden />}
                  {POINTS_ENABLED && (
                    <div className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-white/10">
                      <motion.div
                        className="h-full rounded-full bg-primary"
                        initial={false}
                        animate={{ width: `${Math.min(100, (p.score / room.settings.winScore) * 100)}%` }}
                        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
                      />
                    </div>
                  )}
                  {POINTS_ENABLED && (p.streak || 0) >= 2 && (
                    <motion.span
                      key={p.streak}
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="streak-badge"
                      title={t("pts.streakN", { n: p.streak })}
                    >
                      <FiZap size={11} />{p.streak}
                    </motion.span>
                  )}
                  {POINTS_ENABLED && (
                    <span className="w-[4.5rem] text-right text-sm font-bold">
                      <AnimatedNumber value={p.score} /> <span className="text-xs font-medium text-muted">{t("room.pts")}</span> <span aria-hidden>⭐</span>
                    </span>
                  )}
                  {isHost && p.userId !== me.id && (
                    <button className="btn-ghost px-2 py-1 text-xs" title={t("room.makeHost")}
                      onClick={() => socket.emit("room:transfer-host", { userId: p.userId })}>
                      {t("room.makeHost")}
                    </button>
                  )}
                  {p.userId !== me.id && !iAmSpectator && (
                    reportedPlayers.includes(p.userId) ? (
                      <span className="shrink-0 px-1 text-[10px] font-semibold text-muted">
                        <FiFlag size={10} className="inline align-[-1px]" aria-hidden /> {t("room.reportedTag")}
                      </span>
                    ) : (
                      <button className="-m-1.5 rounded-full p-2.5 text-muted transition-colors hover:bg-white/5 hover:text-red-400" title={t("room.report")} aria-label={t("room.report")}
                        onClick={() => openPlayerReport(p.userId)}>
                        <FiFlag size={14} />
                      </button>
                    )
                  )}
                </motion.div>
              ))}
              {waitingPlayers.length > 0 && (
                <div className="rounded-xl border border-primary/25 bg-primary/[.06] px-3 py-2.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                    <FiClock size={12} aria-hidden /> {t("room.waitingSection")}
                  </p>
                  <div className="mt-2 space-y-1.5">
                    {waitingPlayers.map((p) => (
                      <div key={p.userId} className="flex items-center gap-2">
                        <span className="relative shrink-0">
                          <Avatar user={p} size={24} />
                          {p.connected && (
                            <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-2 border-[#1c0742] bg-green-400" aria-hidden />
                          )}
                        </span>
                        <span className="min-w-0 truncate text-sm font-medium">{displayNameOf(p)}</span>
                        <span className="shrink-0 rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-bold text-primary">{t("room.waitingTag")}</span>
                        {!p.connected && <span className="shrink-0 text-xs text-red-400">{t("room.offlineTag")}</span>}
                        {p.userId !== me.id && !iAmSpectator && !reportedPlayers.includes(p.userId) && (
                          <button className="shrink-0 rounded-full p-1.5 text-muted transition-colors hover:bg-white/5 hover:text-red-400" title={t("room.report")} aria-label={t("room.report")}
                            onClick={() => openPlayerReport(p.userId)}>
                            <FiFlag size={12} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {players.filter((p) => p.spectator).length > 0 && (
                <p className="pt-1 text-xs text-muted">
                  {t("room.spectating", { names: players.filter((p) => p.spectator).map((p) => displayNameOf(p)).join(", ") })}
                </p>
              )}
            </motion.div>
          </div>

          {!iAmSpectator && <VoicePanel roomCode={room.code} meId={me.id} />}
        </aside>

        <div className="room-chat-col lg:sticky lg:top-24 lg:h-[calc(100vh-8rem)]">
          <ChatPanel socket={socket} roomCode={room.code} meId={me.id} hostId={room.hostId} readOnly={iAmSpectator} />
        </div>
      </div>

      {/* Floating card overlay: during the card-focused phases the dealt
          card + that phase's controls float centred over a softly blurred
          room; it fades/scales out when the turn resolves. */}
      <AnimatePresence>
        {cardFocusPhase && (
          <motion.div
            key="card-overlay"
            className="card-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
          >
            <motion.div
              className="card-overlay-wrap"
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ type: "spring", stiffness: 260, damping: 26 }}
            >
              {overlayCardType && (
                <span className={`card-type-ribbon is-${overlayCardType}`}>
                  {overlayCardType === "truth" ? t("room.truth") : t("room.dare")}
                </span>
              )}
              {overlayCardType && (
                <span className={`card-corner-index is-${overlayCardType}`} aria-hidden>
                  {overlayCardType === "truth" ? "T" : "D"}
                </span>
              )}
              <span className="card-overlay-crown" aria-hidden>
                <CrownMark size={64} />
              </span>
              <div className="card-overlay-panel">
                <div className="card-overlay-content">{cardFocusUI}</div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {showCloseConfirm && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18 }}
          onClick={() => setShowCloseConfirm(false)}
        >
          <motion.div
            className="card w-full max-w-sm p-5 shadow-lift"
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={t("room.closeConfirmTitle")}
          >
            <h3 className="font-bold">{t("room.closeConfirmTitle")}</h3>
            <p className="mt-2 text-sm text-muted">{t("room.closeConfirmBody")}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-accent flex-1" onClick={closeRoom}>{t("room.closeConfirmBtn")}</button>
              <button className="btn-ghost" onClick={() => setShowCloseConfirm(false)}>{t("room.cancel")}</button>
            </div>
          </motion.div>
        </motion.div>
      )}

      {reportTarget && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18 }}
          onClick={() => setReportTarget(null)}
        >
          <motion.div
            className="card w-full max-w-sm p-5 shadow-lift"
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={t("room.report")}
          >
            <h3 className="font-bold">{t("room.report")}</h3>
            <p className="mt-1.5 text-xs leading-5 text-muted">
              {t("room.reportPlayerNote", { name: reportTargetPlayer ? nameOf(reportTargetPlayer) : "" })}
            </p>
            <div className="mt-3 space-y-2" role="radiogroup" aria-label={t("room.report")}>
              {REPORT_REASON_KEYS.map((r) => (
                <label
                  key={r}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
                    reportReason === r ? "border-primary/60 bg-primary/10 text-white" : "border-white/10 bg-white/[0.03] text-muted hover:text-white"
                  }`}
                >
                  <input
                    type="radio"
                    name="player-report-reason"
                    className="accent-fuchsia-500"
                    checked={reportReason === r}
                    onChange={() => setReportReason(r)}
                  />
                  {t(`room.reportReason.${r}`)}
                </label>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-accent flex-1" onClick={submitReport}>{t("room.submitReport")}</button>
              <button className="btn-ghost" onClick={() => setReportTarget(null)}>{t("room.cancel")}</button>
            </div>
          </motion.div>
        </motion.div>
      )}

      {cardReportKey && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.18 }}
          onClick={() => setCardReportKey(null)}
        >
          <motion.div
            className="card w-full max-w-sm p-5 shadow-lift"
            initial={{ opacity: 0, scale: 0.95, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={t("room.reportCardTitle")}
          >
            <h3 className="font-bold">{t("room.reportCardTitle")}</h3>
            <p className="mt-1.5 text-xs leading-5 text-muted">{t("room.reportCardNote")}</p>
            <div className="mt-3 space-y-2" role="radiogroup" aria-label={t("room.reportCardTitle")}>
              {REPORT_REASON_KEYS.map((r) => (
                <label
                  key={r}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm transition-colors ${
                    cardReportReason === r ? "border-primary/60 bg-primary/10 text-white" : "border-white/10 bg-white/[0.03] text-muted hover:text-white"
                  }`}
                >
                  <input
                    type="radio"
                    name="card-report-reason"
                    className="accent-fuchsia-500"
                    checked={cardReportReason === r}
                    onChange={() => setCardReportReason(r)}
                  />
                  {t(`room.reportReason.${r}`)}
                </label>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className="btn-accent flex-1" onClick={submitCardReport}>{t("room.submitReport")}</button>
              <button className="btn-ghost" onClick={() => setCardReportKey(null)}>{t("room.cancel")}</button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </div>
  );
}
