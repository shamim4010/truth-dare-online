"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import AuthGuard from "@/components/AuthGuard";
import Avatar from "@/components/Avatar";
import { api } from "@/lib/api";
import { getSocket } from "@/lib/socket";
import { useStore } from "@/lib/store";
import { POINTS_ENABLED } from "@/lib/features";
import AnimeBanner from "@/components/AnimeBanner";
import "../banner-friends.css"; // --banner-friends art: Midnight banner on this page only

function FriendsView() {
  const toast = useStore((s) => s.toast);
  const router = useRouter();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [recent, setRecent] = useState([]);
  const [username, setUsername] = useState("");
  const [roomCode, setRoomCode] = useState("");

  const load = useCallback(async () => {
    try {
      const [f, r] = await Promise.all([
        api("/api/users/friends"),
        api("/api/users/me/recent-players"),
      ]);
      setData(f);
      setLoadError("");
      setRecent(r.players || []);
    } catch (e) {
      // Keep the message for the error state below: with only a toast,
      // a failed first load left this page on "Loading friends…"
      // forever with no way to retry.
      setLoadError(e.message);
      toast(e.message, "error");
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const sendRequest = async () => {
    try {
      await api("/api/users/friends/request", { method: "POST", body: { username: username.trim() } });
      toast("Friend request sent!", "success");
      setUsername("");
      load();
    } catch (e) { toast(e.message, "error"); }
  };

  const respond = async (requestId, accept) => {
    try {
      await api("/api/users/friends/respond", { method: "POST", body: { requestId, accept } });
      load();
    } catch (e) { toast(e.message, "error"); }
  };

  const removeFriend = async (userId) => {
    try {
      await api("/api/users/friends/remove", { method: "POST", body: { userId } });
      load();
    } catch (e) { toast(e.message, "error"); }
  };

  const block = async (userId) => {
    try {
      await api("/api/users/block", { method: "POST", body: { userId } });
      toast("User blocked.", "success");
      load();
    } catch (e) { toast(e.message, "error"); }
  };

  const invite = (friendId) => {
    const code = roomCode.trim().toUpperCase();
    if (code.length < 4) {
      toast("Enter the room code you are in first (you must be inside the room).", "error");
      return;
    }
    const sock = getSocket();
    const send = () => {
      // The server acks the invite (see friend:invite in the socket
      // layer): only toast success when it was actually delivered —
      // a silent server-side no-op used to produce a false "sent".
      sock.emit("friend:invite", { toUserId: friendId, roomCode: code }, (res) => {
        if (res && res.ok) toast("Invite sent!", "success");
        else toast((res && res.error) || "Could not send the invite.", "error");
      });
    };
    if (sock.connected) send(); else sock.once("connect", send);
  };

  if (!data && loadError) {
    return (
      <div className="rounded-xl border border-rose-400/15 bg-rose-400/[.05] p-4 text-sm">
        <p className="text-rose-200">{loadError}</p>
        <button onClick={load} className="mt-3 text-xs font-bold text-primary hover:text-white">Try again</button>
      </div>
    );
  }
  if (!data) return <p className="text-muted">Loading friends…</p>;

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h2 className="font-bold">Add a friend</h2>
        <div className="mt-3 flex gap-2">
          <input className="input" placeholder="Exact username" value={username}
            onChange={(e) => setUsername(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") sendRequest(); }} />
          <button className="btn-primary shrink-0" disabled={username.trim().length < 3} onClick={sendRequest}>Send Request</button>
        </div>
        <div className="mt-4 flex gap-2">
          <input className="input uppercase" placeholder="YOUR ROOM CODE (for invites)" maxLength={6}
            value={roomCode} onChange={(e) => setRoomCode(e.target.value.toUpperCase())} />
        </div>
        <p className="mt-1 text-xs text-muted">To invite a friend, join a room first, then enter its code here and tap Invite.</p>
      </div>

      {data.incoming.length > 0 && (
        <div className="card p-5">
          <h2 className="font-bold">Friend requests</h2>
          <div className="mt-3 space-y-2">
            {data.incoming.map((r) => (
              <div key={r.requestId} className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2">
                <Avatar user={r.user} size={34} />
                <span className="font-medium">{r.user.username}</span>
                <div className="ml-auto flex gap-2">
                  <button className="btn-primary px-3 py-1.5 text-sm" onClick={() => respond(r.requestId, true)}>Accept</button>
                  <button className="btn-ghost px-3 py-1.5 text-sm" onClick={() => respond(r.requestId, false)}>Reject</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card p-5">
        <h2 className="font-bold">Friends ({data.friends.length})</h2>
        {data.friends.length === 0 && <p className="mt-2 text-sm text-muted">No friends yet — send a request above.</p>}
        <div className="mt-3 space-y-2">
          {data.friends.map((f) => (
            <div key={f.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2">
              <span className="relative">
                <Avatar user={f} size={34} />
                {f.online && <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-bg" />}
              </span>
              <span className="font-medium">{f.username}</span>
              <span className="text-xs text-muted">{POINTS_ENABLED && <>Lv {f.stats?.level || 1} · </>}{f.online ? "Online" : "Offline"}</span>
              <div className="ml-auto flex gap-1.5">
                <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => invite(f.id)}>Invite to Room</button>
                <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => router.push(`/messages/${f.id}`)}>Message</button>
                <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => removeFriend(f.id)}>Remove</button>
                <button className="btn-ghost px-3 py-1.5 text-xs text-red-300" onClick={() => block(f.id)}>Block</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {recent.length > 0 && (
        <div className="card p-5">
          <h2 className="font-bold">Recent players</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {recent.map((p) => (
              <button key={p.id} className="flex items-center gap-2 rounded-full bg-white/5 py-1 pl-1 pr-3 text-sm hover:bg-white/10"
                onClick={() => setUsername(p.username)}>
                <Avatar user={p} size={26} /> {p.username}
                {p.online && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">Tap a player to fill the add-friend box.</p>
        </div>
      )}
    </div>
  );
}

export default function FriendsPage() {
  return (
    <AuthGuard>
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-1 text-2xl font-extrabold">Friends</h1>
        <p className="mb-5 text-sm text-muted">Manage friends, requests and room invites.</p>
        <AnimeBanner variant="friends" />
        <FriendsView />
      </div>
    </AuthGuard>
  );
}
