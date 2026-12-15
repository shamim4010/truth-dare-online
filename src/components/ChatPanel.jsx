"use client";

import { memo, useEffect, useRef, useState } from "react";
import { FiEye, FiSend, FiSmile, FiTrash2 } from "react-icons/fi";
import { useStore } from "@/lib/store";
import { useT } from "@/lib/i18n";

const QUICK_EMOJIS = ["❤️", "😂", "😮", "👍", "🔥"];

// Memoised: all props are primitives or the stable socket singleton,
// so the panel (and its up-to-100-message list) no longer re-renders on
// every room:update — it keeps its own chat state and socket listeners.
function ChatPanel({ socket, roomCode, meId, hostId, readOnly = false, onIncoming }) {
  const toast = useStore((s) => s.toast);
  const t = useT();
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState({});
  const [replyTo, setReplyTo] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [showEmojis, setShowEmojis] = useState(false);
  const listRef = useRef(null);
  const typingTimeout = useRef(null);
  const typingSentRef = useRef(false); // true while a "typing" state is outstanding

  useEffect(() => {
    if (!socket) return;
    const onHistory = (msgs) => setMessages(msgs || []);
    const onMessage = (m) => { setMessages((prev) => [...prev.slice(-99), m]); if (m.senderId !== meId) onIncoming?.(); };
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
  }, [socket, meId, onIncoming]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // Never let a pending typing-stop timer fire after unmount.
  useEffect(() => () => { clearTimeout(typingTimeout.current); }, []);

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
    <div className="card flex h-full min-h-0 flex-col p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-white">
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden focusable="false">
            <path fill="#e879f9" d="M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4V5a2 2 0 0 1 2-2z" opacity=".92" />
            <circle cx="8.5" cy="10" r="1.4" fill="#2a0a56" />
            <circle cx="12.5" cy="10" r="1.4" fill="#2a0a56" />
            <circle cx="16.5" cy="10" r="1.4" fill="#2a0a56" />
          </svg>
          {t("chat.title")}
        </h3>
        {messages.length > 0 && (
          <button type="button" className="chat-see-all" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
            {expanded ? t("chat.seeLess") : t("chat.seeAll")} <span aria-hidden>›</span>
          </button>
        )}
      </div>
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto pr-1" style={{ maxHeight: expanded ? "none" : 460 }}>
        {messages.length === 0 && (
          <div className="flex flex-col items-center py-8 text-center">
            <svg viewBox="0 0 64 64" width="72" height="72" className="chat-empty-bubble" aria-hidden focusable="false">
              <defs>
                <linearGradient id="chatBubbleGrad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#a855f7" />
                  <stop offset="1" stopColor="#6d28d9" />
                </linearGradient>
              </defs>
              <path fill="url(#chatBubbleGrad)" d="M32 6c13.8 0 25 9.6 25 21.4 0 11.9-11.2 21.5-25 21.5-3.1 0-6.1-.5-8.9-1.4L12 54l2.2-9.6C9.8 40 7 34 7 27.4 7 15.6 18.2 6 32 6z" />
              <circle cx="21" cy="27" r="3.4" fill="#f5d0fe" />
              <circle cx="32" cy="27" r="3.4" fill="#f5d0fe" />
              <circle cx="43" cy="27" r="3.4" fill="#f5d0fe" />
              <circle cx="47" cy="47" r="7.5" fill="#2a0a56" stroke="#c084fc" strokeWidth="2" />
              <path d="M44 47.2 46.2 49.4 50.4 44.8" stroke="#4ade80" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="mt-4 text-sm font-medium text-[#ddd0f5]">{t("chat.emptyShort")}</p>
          </div>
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
                  className="ml-auto hidden text-muted hover:text-red-400 group-hover:block [@media(hover:none)]:block"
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
                <span className="hidden gap-1 group-hover:flex [@media(hover:none)]:flex">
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
          {showEmojis && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {QUICK_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  className="grid min-h-[40px] min-w-[40px] place-items-center rounded-full bg-white/5 text-lg transition-all hover:bg-white/10 active:scale-90"
                  onClick={() => setInput((v) => (v + e).slice(0, 500))}
                  aria-label={`Insert ${e}`}
                >
                  {e}
                </button>
              ))}
            </div>
          )}
          <div className="chat-input-area mt-3 flex items-center gap-1.5">
            <button
              type="button"
              className="chat-emoji-btn"
              onClick={() => setShowEmojis((v) => !v)}
              aria-expanded={showEmojis}
              aria-label="Emoji"
            >
              <FiSmile size={21} />
            </button>
            <input
              className="input"
              placeholder={t("chat.placeholder")}
              maxLength={500}
              value={input}
              onChange={onType}
              onKeyDown={(e) => { if (e.key === "Enter") send(); }}
            />
            <button onClick={send} className="chat-send-btn" aria-label={t("chat.send")}>
              <FiSend size={19} />
            </button>
          </div>
          <p className="mt-2 text-[11px] text-muted">{t("chat.footer")}</p>
        </>
      )}
      <span className="hidden">{toast ? "" : ""}</span>
    </div>
  );
}

export default memo(ChatPanel);
