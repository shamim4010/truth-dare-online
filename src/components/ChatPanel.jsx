"use client";

import { useEffect, useRef, useState } from "react";
import { FiEye, FiSend, FiTrash2 } from "react-icons/fi";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";

const QUICK_EMOJIS = ["❤️", "😂", "😮", "👍", "🔥"];

export default function ChatPanel({ socket, roomCode, meId, hostId, readOnly = false }) {
  const toast = useStore((s) => s.toast);
  const t = useT();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState({});
  const [replyTo, setReplyTo] = useState(null);
  const listRef = useRef(null);
  const typingTimeout = useRef(null);
  const typingSentRef = useRef(false); // true while a "typing" state is outstanding

  useEffect(() => {
    if (!socket) return;
    const onHistory = (msgs) => setMessages(msgs || []);
    const onMessage = (m) => setMessages((prev) => [...prev.slice(-99), m]);
    const onReaction = ({ messageId, reactions }) =>
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions } : m)));
    const onDeleted = ({ messageId }) =>
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, text: "", deleted: true } : m)));
    const onTyping = ({ userId, username, displayName, isTyping }) =>
      setTyping((prev) => ({ ...prev, [userId]: isTyping ? (displayName || username) : undefined }));

    socket.on("chat:history", onHistory);
    socket.on("chat:message", onMessage);
    socket.on("chat:reaction-update", onReaction);
    socket.on("chat:message-deleted", onDeleted);
    socket.on("chat:typing", onTyping);
    return () => {
      socket.off("chat:history", onHistory);
      socket.off("chat:message", onMessage);
      socket.off("chat:reaction-update", onReaction);
      socket.off("chat:message-deleted", onDeleted);
      socket.off("chat:typing", onTyping);
    };
  }, [socket]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = () => {
    const text = input.trim();
    if (!text || !socket) return;
    socket.emit("chat:message", { roomCode, text, replyToId: replyTo?.id || "" });
    setInput("");
    setReplyTo(null);
    clearTimeout(typingTimeout.current);
    typingSentRef.current = false;
    socket.emit("chat:typing", { roomCode, isTyping: false });
  };

  const onType = (e) => {
    setInput(e.target.value);
    if (!socket) return;
    // Emit "typing" only on the transition into typing — not per keystroke.
    if (!typingSentRef.current) {
      typingSentRef.current = true;
      socket.emit("chat:typing", { roomCode, isTyping: true });
    }
    clearTimeout(typingTimeout.current);
    typingTimeout.current = setTimeout(() => {
      typingSentRef.current = false;
      socket.emit("chat:typing", { roomCode, isTyping: false });
    }, 1500);
  };

  const typingNames = Object.values(typing).filter(Boolean);

  return (
    <div className="card flex h-full min-h-[420px] flex-col p-4">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">{t("chat.title")}</h3>
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto pr-1" style={{ maxHeight: 460 }}>
        {messages.length === 0 && (
          <p className="py-6 text-center text-sm text-muted">
            {t("chat.empty")}
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`group rounded-xl px-3 py-2 ${m.kind !== "chat" ? "bg-secondary/10" : m.senderId === meId ? "bg-primary/15" : "bg-white/[0.04]"}`}>
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-semibold">{m.senderName}</span>
              <span className="text-[11px] text-muted">
                {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
              {!readOnly && (m.senderId === meId || hostId === meId) && m.kind === "chat" && (
                <button
                  className="ml-auto hidden text-muted hover:text-red-400 group-hover:block"
                  onClick={() => socket.emit("chat:delete", { roomCode, messageId: m.id })}
                  aria-label={t("chat.delete")}
                >
                  <FiTrash2 size={13} />
                </button>
              )}
            </div>
            {m.replyToId && (
              <p className="text-[11px] italic text-muted">{t("chat.replyingGeneric")}</p>
            )}
            <p className="whitespace-pre-wrap break-words text-sm">
              {m.deleted ? <span className="italic text-muted">{t("chat.deleted")}</span> : m.text}
            </p>
            {!readOnly && !m.deleted && m.kind === "chat" && (
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {Object.entries(m.reactions || {}).map(([emoji, users]) => (
                  <button
                    key={emoji}
                    onClick={() => socket.emit("chat:react", { roomCode, messageId: m.id, emoji })}
                    className={`rounded-full px-2 py-0.5 text-xs ${users.includes(meId) ? "bg-primary/40" : "bg-white/10"}`}
                  >
                    {emoji} {users.length}
                  </button>
                ))}
                <span className="hidden gap-1 group-hover:flex">
                  {QUICK_EMOJIS.map((e) => (
                    <button key={e} className="text-sm opacity-70 hover:opacity-100"
                      onClick={() => socket.emit("chat:react", { roomCode, messageId: m.id, emoji: e })}>
                      {e}
                    </button>
                  ))}
                  <button className="ml-1 text-xs text-muted hover:text-white" onClick={() => setReplyTo(m)}>
                    {t("chat.reply")}
                  </button>
                </span>
              </div>
            )}
          </div>
        ))}
      </div>
      {typingNames.length > 0 && (
        <p className="pt-2 text-xs italic text-muted">{t("chat.typing", { names: typingNames.join(", ") })}</p>
      )}
      {readOnly ? (
        <p className="mt-3 flex items-center justify-center gap-1.5 rounded-lg bg-white/5 px-3 py-2 text-center text-xs text-muted">
          <FiEye size={13} /> {t("chat.spectatorReadOnly")}
        </p>
      ) : (
        <>
          {replyTo && (
            <div className="mt-2 flex items-center justify-between rounded-lg bg-white/5 px-3 py-1.5 text-xs">
              <span className="truncate">{t("chat.replyingTo")} <b>{replyTo.senderName}</b>: {replyTo.text.slice(0, 60)}</span>
              <button onClick={() => setReplyTo(null)} className="text-muted hover:text-white">✕</button>
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <input
              className="input"
              placeholder={t("chat.placeholder")}
              maxLength={500}
              value={input}
              onChange={onType}
              onKeyDown={(e) => { if (e.key === "Enter") send(); }}
            />
            <button onClick={send} className="btn-primary shrink-0 px-4" aria-label={t("chat.send")}>
              <FiSend />
            </button>
          </div>
          <p className="mt-2 text-[11px] text-muted">{t("chat.footer")}</p>
        </>
      )}
      <span className="hidden">{toast ? "" : ""}</span>
    </div>
  );
}
