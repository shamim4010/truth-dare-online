"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  FiCheck, FiCopy, FiFlag, FiLogOut, FiPause, FiPlay, FiSkipForward, FiX,
} from "react-icons/fi";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import Bottle from "@/components/Bottle";
import ChatPanel from "@/components/ChatPanel";
import VoicePanel from "@/components/VoicePanel";
import { getSocket } from "@/lib/socket";
import { useStore } from "@/lib/store";
import { api } from "@/lib/api";

const REACTIONS = ["❤️", "😂", "😮", "👏", "🔥", "🎉"];

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1000;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.75));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function LoadingCard({ type }) {
  return (
    <motion.div
      initial={{ rotateY: 90, opacity: 0 }}
      animate={{ rotateY: 0, opacity: 1 }}
      className="mx-auto w-full max-w-sm"
      style={{ perspective: 800 }}
    >
      <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-primary/30 via-surface2 to-secondary/20 p-8 text-center shadow-glow">
        <motion.div
          animate={{ rotateY: [0, 180, 360] }}
          transition={{ repeat: Infinity, duration: 2.2, ease: "easeInOut" }}
          className="text-5xl"
        >
          {type === "truth" ? "💬" : "🔥"}
        </motion.div>
        <p className="mt-4 font-semibold">
          {type === "truth" ? "Your Truth is coming…" : "Your Dare is coming…"}
        </p>
        <p className="mt-1 text-sm text-muted">Another player is dealing your card.</p>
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

export default function RoomPage() {
  const { code } = useParams();
  const router = useRouter();
  const user = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const [socket, setSocket] = useState(null);
  const [room, setRoom] = useState(null);
  const [joinError, setJoinError] = useState("");
  const [needPassword, setNeedPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [spinEvent, setSpinEvent] = useState(null);
  const [customText, setCustomText] = useState("");
  const [answer, setAnswer] = useState("");
  const [proofPreview, setProofPreview] = useState("");
  const [floating, setFloating] = useState([]);
  const [summary, setSummary] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState("");
  const joinedRef = useRef(false);

  const doJoin = useCallback((sock, pw) => {
    sock.emit("room:join", { code, password: pw || undefined }, (res) => {
      if (!res?.ok) {
        if ((res?.error || "").toLowerCase().includes("password")) {
          setNeedPassword(true);
          setJoinError(res.error);
        } else {
          setJoinError(res?.error || "Could not join the room.");
        }
        return;
      }
      setNeedPassword(false);
      setJoinError("");
      joinedRef.current = true;
      if (res.spectator) toast("You joined as a spectator — you will play in the next game.", "info");
    });
  }, [code, toast]);

  useEffect(() => {
    if (!user) return;
    const sock = getSocket();
    setSocket(sock);
    const onConnect = () => doJoin(sock, password);
    sock.on("connect", onConnect);
    if (sock.connected) doJoin(sock, password);
    const onUpdate = (r) => setRoom(r);
    const onSpin = (e) => setSpinEvent({ ...e, at: Date.now() });
    const onToast = ({ message }) => toast(message, "error");
    const onReaction = (r) => {
      const id = Math.random().toString(36).slice(2);
      setFloating((f) => [...f.slice(-14), { id, ...r, left: 8 + Math.random() * 84 }]);
      setTimeout(() => setFloating((f) => f.filter((x) => x.id !== id)), 2600);
    };
    const onEnded = (data) => setSummary(data);
    const onKicked = () => {
      toast("You were removed from the room by the host.", "error");
      router.push("/");
    };
    sock.on("room:update", onUpdate);
    sock.on("game:spin", onSpin);
    sock.on("error:toast", onToast);
    sock.on("game:reaction", onReaction);
    sock.on("game:ended", onEnded);
    sock.on("room:kicked", onKicked);
    return () => {
      sock.off("connect", onConnect);
      sock.off("room:update", onUpdate);
      sock.off("game:spin", onSpin);
      sock.off("error:toast", onToast);
      sock.off("game:reaction", onReaction);
      sock.off("game:ended", onEnded);
      sock.off("room:kicked", onKicked);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, code]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  if (!user) return <AuthGuard><span /></AuthGuard>;
  const me = user;

  if (needPassword) {
    return (
      <div className="mx-auto max-w-sm py-16">
        <div className="card p-6">
          <h2 className="text-lg font-bold">This room is password protected</h2>
          <p className="mt-1 text-sm text-red-400">{joinError}</p>
          <input type="password" className="input mt-4" placeholder="Room password"
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <button className="btn-primary mt-4 w-full" onClick={() => socket && doJoin(socket, password)}>
            Join Room
          </button>
          <button className="btn-ghost mt-2 w-full" onClick={() => router.push("/")}>Back</button>
        </div>
      </div>
    );
  }

  if (joinError && !room) {
    return (
      <div className="mx-auto max-w-sm py-16 text-center">
        <div className="card p-6">
          <p className="text-red-400">{joinError}</p>
          <button className="btn-primary mt-4" onClick={() => router.push("/")}>Back to Dashboard</button>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-primary" />
      </div>
    );
  }

  const g = room.game;
  const players = room.players;
  const active = players.filter((p) => !p.spectator);
  const mePlayer = players.find((p) => p.userId === me.id);
  const isHost = room.hostId === me.id;
  const current = g?.currentPlayerId ? players.find((p) => p.userId === g.currentPlayerId) : null;
  const isMyTurn = g?.currentPlayerId === me.id;
  const phase = g?.phase;
  const secondsLeft = g?.deadline ? Math.max(0, Math.ceil((g.deadline - now) / 1000)) : null;

  const copyInvite = async () => {
    const link = `${window.location.origin}/room/${room.code}`;
    try {
      await navigator.clipboard.writeText(link);
      toast("Invite link copied!", "success");
    } catch {
      toast(link, "info");
    }
  };

  const leave = () => {
    socket?.emit("room:leave");
    router.push("/");
  };

  const submitReport = async () => {
    try {
      await api("/api/users/report", {
        method: "POST",
        body: { targetUserId: reportTarget, roomCode: room.code, reason: reportReason },
      });
      toast("Report submitted. Our team will review it.", "success");
      setReportTarget(null);
      setReportReason("");
    } catch (err) {
      toast(err.message, "error");
    }
  };

  return (
    <div className="relative">
      {/* floating reactions */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 top-0 z-40 overflow-hidden">
        <AnimatePresence>
          {floating.map((f) => (
            <motion.div
              key={f.id}
              initial={{ y: 80, opacity: 0, scale: 0.6 }}
              animate={{ y: -220, opacity: [0, 1, 1, 0], scale: 1.2 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 2.5, ease: "easeOut" }}
              className="absolute bottom-24 text-4xl"
              style={{ left: `${f.left}%` }}
            >
              {f.emoji}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div>
          <h1 className="text-xl font-extrabold">{room.name}</h1>
          <p className="text-sm text-muted">
            Room <span className="font-mono font-bold text-white">{room.code}</span> · {room.settings.mode} ·{" "}
            {room.settings.language === "bn" ? "বাংলা" : room.settings.language === "en" ? "English" : "BN + EN"} ·{" "}
            first to {room.settings.winScore}
          </p>
        </div>
        <div className="ml-auto flex gap-2">
          <button onClick={copyInvite} className="btn-ghost px-3 py-2 text-sm"><FiCopy /> Invite</button>
          {isHost && room.status === "playing" && (
            g?.paused
              ? <button onClick={() => socket.emit("game:resume")} className="btn-secondary px-3 py-2 text-sm"><FiPlay /> Resume</button>
              : <button onClick={() => socket.emit("game:pause")} className="btn-ghost px-3 py-2 text-sm"><FiPause /> Pause</button>
          )}
          <button onClick={leave} className="btn-ghost px-3 py-2 text-sm text-red-300"><FiLogOut /> Leave</button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="space-y-4">
          <div className="card relative p-5">
            {g?.paused && (
              <div className="absolute inset-0 z-20 flex items-center justify-center rounded-2xl bg-black/70">
                <p className="text-lg font-bold">⏸ Game paused by the host</p>
              </div>
            )}

            {room.status === "lobby" && (
              <div>
                <h2 className="text-lg font-bold">Lobby</h2>
                <p className="mt-1 text-sm text-muted">
                  Everyone taps Ready, then the host starts. Mode: <b className="text-white">{room.settings.mode}</b> ·
                  Max {room.settings.maxPlayers} players · Skip limit {room.settings.skipLimit} ·
                  {room.settings.turnTimerSec > 0 ? ` Turn timer ${room.settings.turnTimerSec}s ·` : ""} Win at {room.settings.winScore} points.
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {players.map((p) => (
                    <div key={p.userId} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2">
                      <Avatar user={p} size={36} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {p.username} {p.userId === me.id && <span className="text-muted">(you)</span>}
                          {p.isHost && <span className="ml-1 rounded bg-accent/25 px-1.5 py-0.5 text-[10px] text-accent">HOST</span>}
                          {p.spectator && <span className="ml-1 rounded bg-white/10 px-1.5 py-0.5 text-[10px]">SPECTATOR</span>}
                        </p>
                        <p className="text-xs text-muted">{p.connected ? (p.ready ? "✅ Ready" : "Not ready") : "Offline"}</p>
                      </div>
                      {isHost && p.userId !== me.id && (
                        <div className="ml-auto flex gap-1">
                          <button className="btn-ghost px-2 py-1 text-xs" onClick={() => socket.emit("room:transfer-host", { userId: p.userId })}>Make host</button>
                          <button className="btn-ghost px-2 py-1 text-xs text-red-300" onClick={() => socket.emit("room:kick", { userId: p.userId })}>Kick</button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <div className="mt-5 flex flex-wrap gap-2">
                  {!isHost && mePlayer && (
                    <button
                      onClick={() => socket.emit("room:ready", { ready: !mePlayer.ready })}
                      className={mePlayer.ready ? "btn-ghost" : "btn-primary"}
                    >
                      {mePlayer.ready ? <><FiX /> Not Ready</> : <><FiCheck /> I&apos;m Ready</>}
                    </button>
                  )}
                  {isHost && (
                    <button
                      onClick={() => socket.emit("game:start")}
                      className="btn-primary"
                      disabled={active.length < room.settings.minPlayers}
                    >
                      <FiPlay /> Start Game ({active.filter((p) => p.ready).length}/{active.length} ready)
                    </button>
                  )}
                </div>
              </div>
            )}

            {room.status === "playing" && g && (
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="text-muted">Turn {g.turnNumber}</span>
                  {secondsLeft !== null && phase === "answering" && (
                    <span className={`rounded-md px-2 py-0.5 font-mono ${secondsLeft <= 10 ? "bg-red-500/25 text-red-200" : "bg-white/5"}`}>
                      ⏱ {secondsLeft}s
                    </span>
                  )}
                  <span className="text-muted">
                    {phase === "spinning" && "Spinning the bottle…"}
                    {phase === "chooseType" && `${current?.username} is choosing`}
                    {phase === "dealing" && "Dealing a card…"}
                    {phase === "answering" && `${current?.username} is on a ${g.card?.type === "truth" ? "Truth" : "Dare"}`}
                    {phase === "roundEnd" && "Round complete"}
                  </span>
                </div>

                {(phase === "spinning" || phase === "chooseType" || phase === "dealing") && (
                  <Bottle players={active} spinEvent={spinEvent} currentPlayerId={g.currentPlayerId || g.spinTargetId} />
                )}

                {phase === "chooseType" && (
                  <div className="mt-4 text-center">
                    {isMyTurn ? (
                      <>
                        <p className="mb-3 font-semibold">The bottle picked you! Choose:</p>
                        <div className="flex justify-center gap-3">
                          <button onClick={() => socket.emit("game:choose-type", { type: "truth" })} className="btn-secondary px-8 py-3 text-lg">💬 Truth</button>
                          <button onClick={() => socket.emit("game:choose-type", { type: "dare" })} className="btn-accent px-8 py-3 text-lg">🔥 Dare</button>
                        </div>
                      </>
                    ) : (
                      <p className="text-muted">{current?.username} is choosing Truth or Dare…</p>
                    )}
                  </div>
                )}

                {phase === "dealing" && (
                  <div className="mt-4">
                    {isMyTurn ? (
                      <LoadingCard type={g.chosenType} />
                    ) : (
                      <div className="mx-auto max-w-md text-center">
                        <p className="font-semibold">
                          {current?.username} picked {g.chosenType === "truth" ? "💬 Truth" : "🔥 Dare"} — deal their card!
                        </p>
                        <button onClick={() => socket.emit("game:deal-random")} className="btn-primary mt-3 w-full">
                          🎲 Deal a Random {g.chosenType === "truth" ? "Question" : "Challenge"}
                        </button>
                        <div className="my-3 flex items-center gap-3 text-xs text-muted">
                          <span className="h-px flex-1 bg-white/10" /> or write a custom one <span className="h-px flex-1 bg-white/10" />
                        </div>
                        <textarea
                          className="input"
                          rows={2}
                          maxLength={300}
                          placeholder={g.chosenType === "truth" ? "Write a custom truth question…" : "Write a custom dare challenge…"}
                          value={customText}
                          onChange={(e) => setCustomText(e.target.value)}
                        />
                        <button
                          onClick={() => { socket.emit("game:deal-custom", { text: customText }); setCustomText(""); }}
                          disabled={customText.trim().length < 3}
                          className="btn-secondary mt-2 w-full"
                        >
                          Send Custom Card
                        </button>
                        <p className="mt-2 text-xs text-muted">First card dealt wins — be quick!</p>
                      </div>
                    )}
                  </div>
                )}

                {phase === "answering" && g.card && (
                  <motion.div
                    initial={{ opacity: 0, y: 16, rotateX: -12 }}
                    animate={{ opacity: 1, y: 0, rotateX: 0 }}
                    className="mx-auto max-w-lg"
                  >
                    <div className={`rounded-3xl border p-6 text-center shadow-card ${
                      g.card.type === "truth"
                        ? "border-secondary/40 bg-gradient-to-br from-secondary/20 to-surface2"
                        : "border-accent/40 bg-gradient-to-br from-accent/20 to-surface2"
                    }`}>
                      <p className="text-xs font-bold uppercase tracking-widest text-muted">
                        {g.card.type === "truth" ? "💬 Truth" : "🔥 Dare"} · for {current?.username}
                        {g.card.source === "custom" ? " · custom card" : g.card.category ? ` · ${g.card.category}` : ""}
                      </p>
                      <p className="mt-3 text-xl font-bold leading-snug">{g.card.text}</p>
                    </div>

                    {isMyTurn ? (
                      <div className="mt-4 space-y-3">
                        {g.card.type === "truth" ? (
                          <>
                            <textarea
                              className="input"
                              rows={3}
                              maxLength={1000}
                              placeholder="Write your honest answer — everyone will see it…"
                              value={answer}
                              onChange={(e) => setAnswer(e.target.value)}
                            />
                            <button
                              className="btn-primary w-full"
                              disabled={answer.trim().length < 1}
                              onClick={() => { socket.emit("game:answer", { text: answer }); setAnswer(""); }}
                            >
                              Submit Answer (+5 points)
                            </button>
                          </>
                        ) : (
                          <>
                            {proofPreview ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={proofPreview} alt="Dare proof preview" className="mx-auto max-h-64 rounded-xl" />
                            ) : (
                              <p className="text-center text-sm text-muted">Complete the dare, then upload a photo as proof.</p>
                            )}
                            <label className="btn-ghost w-full cursor-pointer">
                              📷 {proofPreview ? "Choose a different photo" : "Upload proof photo"}
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async (e) => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  try {
                                    setProofPreview(await compressImage(file));
                                  } catch {
                                    toast("Could not read that image.", "error");
                                  }
                                }}
                              />
                            </label>
                            <button
                              className="btn-accent w-full"
                              disabled={!proofPreview}
                              onClick={() => { socket.emit("game:proof", { image: proofPreview }); setProofPreview(""); }}
                            >
                              Submit Proof (+5 points)
                            </button>
                          </>
                        )}
                        <button
                          className="btn-ghost w-full text-muted"
                          onClick={() => socket.emit("game:skip")}
                          disabled={(mePlayer?.skipsUsed || 0) >= room.settings.skipLimit}
                        >
                          <FiSkipForward /> Skip (−5) · {(mePlayer?.skipsUsed || 0)}/{room.settings.skipLimit} used
                        </button>
                        {isHost && !isMyTurn && null}
                      </div>
                    ) : (
                      <p className="mt-4 text-center text-sm text-muted">
                        Waiting for {current?.username} to {g.card.type === "truth" ? "answer" : "upload proof"}…
                      </p>
                    )}
                    {isHost && !isMyTurn && current && !current.connected && (
                      <button className="btn-ghost mt-3 w-full text-sm" onClick={() => socket.emit("game:force-skip")}>
                        Skip disconnected player
                      </button>
                    )}
                  </motion.div>
                )}

                {phase === "roundEnd" && (
                  <div className="mx-auto max-w-lg text-center">
                    {g.lastAnswer && (
                      <div className="rounded-2xl bg-secondary/10 p-4">
                        <p className="text-sm text-muted">💬 {g.lastAnswer.username} answered:</p>
                        <p className="mt-1 font-medium">{g.lastAnswer.text}</p>
                      </div>
                    )}
                    {g.lastProof && (
                      <div className="mt-3 rounded-2xl bg-accent/10 p-4">
                        <p className="text-sm text-muted">🔥 {g.lastProof.username}&apos;s dare proof:</p>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={g.lastProof.image} alt="Dare proof" className="mx-auto mt-2 max-h-72 rounded-xl" />
                      </div>
                    )}
                    <p className="mt-4 text-sm text-muted">Next spin in a moment…</p>
                  </div>
                )}
              </div>
            )}

            {room.status === "finished" && (
              <div className="text-center">
                <motion.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-6xl">🏆</motion.div>
                <h2 className="mt-3 text-2xl font-extrabold">
                  {summary?.winnerId
                    ? `${players.find((p) => p.userId === summary.winnerId)?.username || "Someone"} wins!`
                    : "Game over!"}
                </h2>
                <div className="mx-auto mt-5 max-w-md space-y-2 text-left">
                  {(summary?.summary || [...active].sort((a, b) => b.score - a.score)).map((s, i) => (
                    <div key={s.userId} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-4 py-2">
                      <span className="w-6 font-bold text-muted">#{i + 1}</span>
                      <span className="font-semibold">{s.username}</span>
                      <span className="ml-auto text-sm text-muted">
                        💬 {s.truths} · 🔥 {s.dares} · ⏭ {s.skips} · <b className="text-white">{s.score} pts</b>
                      </span>
                    </div>
                  ))}
                </div>
                {g?.history?.length > 0 && (
                  <details className="mx-auto mt-5 max-w-md text-left">
                    <summary className="cursor-pointer text-sm font-semibold text-muted">Turn history ({g.history.length})</summary>
                    <div className="mt-2 max-h-56 space-y-1 overflow-y-auto pr-1">
                      {g.history.map((h, i) => (
                        <p key={i} className="rounded-lg bg-white/[0.03] px-3 py-1.5 text-xs">
                          #{h.turnNumber} {h.username} · {h.type === "truth" ? "💬" : "🔥"} {h.cardText}
                          {h.answer && <span className="block text-muted">→ {h.answer}</span>}
                          <span className="text-muted"> · {h.outcome} {h.points ? `(${h.points > 0 ? "+" : ""}${h.points})` : ""}</span>
                        </p>
                      ))}
                    </div>
                  </details>
                )}
                {isHost && (
                  <button onClick={() => { setSummary(null); socket.emit("game:back-to-lobby"); }} className="btn-primary mt-6">
                    Back to Lobby
                  </button>
                )}
              </div>
            )}
          </div>

          {/* reactions + scoreboard */}
          <div className="card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-muted">React:</span>
              {REACTIONS.map((e) => (
                <button key={e} onClick={() => socket.emit("game:react", { emoji: e })}
                  className="rounded-full bg-white/5 px-3 py-1.5 text-lg transition hover:scale-110 hover:bg-white/10">
                  {e}
                </button>
              ))}
            </div>
            <div className="mt-4 space-y-2">
              {[...active].sort((a, b) => b.score - a.score).map((p) => (
                <div key={p.userId} className="flex items-center gap-3">
                  <Avatar user={p} size={30} />
                  <span className="w-28 truncate text-sm font-medium">
                    {p.username}
                    {!p.connected && <span className="text-xs text-red-400"> (offline)</span>}
                  </span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/10">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-primary to-accent"
                      animate={{ width: `${Math.min(100, (p.score / room.settings.winScore) * 100)}%` }}
                    />
                  </div>
                  <span className="w-14 text-right text-sm font-bold">{p.score} pts</span>
                  {p.userId !== me.id && (
                    <button className="text-muted hover:text-red-400" title="Report player"
                      onClick={() => setReportTarget(p.userId)}>
                      <FiFlag size={14} />
                    </button>
                  )}
                </div>
              ))}
              {players.filter((p) => p.spectator).length > 0 && (
                <p className="pt-1 text-xs text-muted">
                  Spectating: {players.filter((p) => p.spectator).map((p) => p.username).join(", ")}
                </p>
              )}
            </div>
          </div>

          <VoicePanel roomCode={room.code} meId={me.id} />
        </div>

        <div className="lg:sticky lg:top-24 lg:h-[calc(100vh-8rem)]">
          <ChatPanel socket={socket} roomCode={room.code} meId={me.id} hostId={room.hostId} />
        </div>
      </div>

      {reportTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4">
          <div className="card w-full max-w-sm p-5">
            <h3 className="font-bold">Report player</h3>
            <textarea className="input mt-3" rows={3} maxLength={500} placeholder="What happened?"
              value={reportReason} onChange={(e) => setReportReason(e.target.value)} />
            <div className="mt-4 flex gap-2">
              <button className="btn-accent flex-1" disabled={reportReason.trim().length < 3} onClick={submitReport}>Submit Report</button>
              <button className="btn-ghost" onClick={() => setReportTarget(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
