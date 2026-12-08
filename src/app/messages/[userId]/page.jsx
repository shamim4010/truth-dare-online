"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import AuthGuard from "@/components/AuthGuard";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useStore } from "@/lib/store";

/** Direct messages with one user (REST history + Socket.IO live delivery). */
function DMView() {
  const { userId } = useParams();
  const me = useStore((s) => s.user);
  const toast = useStore((s) => s.toast);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const listRef = useRef(null);

  useEffect(() => {
    api(`/api/users/me/conversations/${userId}/messages`)
      .then((d) => setMessages(d.messages || []))
      .catch((e) => toast(e.message, "error"));
  }, [userId, toast]);

  useEffect(() => {
    const sock = getSocket();
    const onDm = (m) => {
      if (m.senderId === userId || m.senderId === me.id) {
        setMessages((prev) => [...prev, m]);
      }
    };
    // The server reports DM rejections (blocked, rate limit) as
    // error:toast — the room page listens for it, this page did not,
    // so a rejected DM vanished with the cleared input and no feedback.
    const onErrorToast = ({ message } = {}) => {
      if (message) toast(message, "error");
    };
    sock.on("chat:dm", onDm);
    sock.on("error:toast", onErrorToast);
    return () => {
      sock.off("chat:dm", onDm);
      sock.off("error:toast", onErrorToast);
    };
  }, [userId, me.id, toast]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const send = () => {
    const text = input.trim();
    if (!text) return;
    getSocket().emit("chat:dm", { toUserId: userId, text });
    setInput("");
  };

  return (
    <div className="card flex min-h-[60vh] flex-col p-4">
      <div ref={listRef} className="flex-1 space-y-2 overflow-y-auto">
        {messages.length === 0 && <p className="py-8 text-center text-sm text-muted">No messages yet. Say hello!</p>}
        {messages.map((m) => (
          <div key={m.id} className={`max-w-[80%] rounded-2xl px-4 py-2 text-sm ${
            m.senderId === me.id ? "ml-auto bg-primary/25" : "bg-white/[0.05]"
          }`}>
            <p className="whitespace-pre-wrap break-words">{m.text}</p>
            <p className="mt-0.5 text-right text-[10px] text-muted">
              {new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
            </p>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <input className="input" placeholder="Write a message…" maxLength={500} value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") send(); }} />
        <button className="btn-primary shrink-0" onClick={send}>Send</button>
      </div>
    </div>
  );
}

export default function MessagesPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-2xl">
        <h1 className="mb-5 text-2xl font-extrabold">Direct Messages</h1>
        <DMView />
      </div>
    </AuthGuard>
  );
}
