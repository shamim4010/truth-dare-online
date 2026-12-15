"use client";

import { memo, useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { FiMic, FiMicOff, FiPhoneOff, FiVideo, FiVideoOff } from "react-icons/fi";
import { getToken } from "@/lib/api";
import { SOCKET_URL } from "@/lib/socket";
import { useStore } from "@/lib/store";

/**
 * PHASE 2 — Voice / Video (WebRTC).
 * Signaling runs over the dedicated /rtc Socket.IO namespace on the game
 * server (offer/answer/ICE relay). Media is peer-to-peer; production needs
 * STUN/TURN infrastructure (e.g. coturn or a hosted TURN service).
 * Joining is explicit and permission-gated: nothing is captured until the
 * user clicks "Join Voice" and grants browser permission.
 */
const RTC_URL = SOCKET_URL + "/rtc";
const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

// Memoised: props are primitives, so room-page re-renders no longer
// cascade into the voice panel.
function VoicePanel({ roomCode, meId, variant }) {
  const toast = useStore((s) => s.toast);
  const [joined, setJoined] = useState(false);
  const [joining, setJoining] = useState(false);
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(true);
  const [peers, setPeers] = useState({}); // userId -> {pc, stream}
  const socketRef = useRef(null);
  const localStreamRef = useRef(null);
  const localVideoRef = useRef(null);
  const peersRef = useRef({});

  const attachRemote = (userId, stream) => {
    setPeers((prev) => ({ ...prev, [userId]: { stream } }));
    setTimeout(() => {
      const el = document.getElementById(`rtc-audio-${userId}`);
      if (el && el.srcObject !== stream) el.srcObject = stream;
    }, 50);
  };

  const createPeer = (rtcSocket, userId, initiator) => {
    if (peersRef.current[userId]) return peersRef.current[userId];
    const pc = new RTCPeerConnection(ICE);
    peersRef.current[userId] = pc;
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
    }
    pc.ontrack = (e) => attachRemote(userId, e.streams[0]);
    pc.onicecandidate = (e) => {
      if (e.candidate) rtcSocket.emit("rtc:signal", { toUserId: userId, data: { candidate: e.candidate } });
    };
    if (initiator) {
      pc.onnegotiationneeded = async () => {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          rtcSocket.emit("rtc:signal", { toUserId: userId, data: { sdp: pc.localDescription } });
        } catch { /* phase-2 shell */ }
      };
    }
    return pc;
  };

  const join = async (withVideo = false) => {
    // Guard the async gap: until setJoined lands, the Join button is
    // still on screen, and a second tap used to open a SECOND RTC
    // socket + mic stream, leaking the first (socketRef/localStreamRef
    // were overwritten and never cleaned up).
    if (joined || joining) return;
    setJoining(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo });
      if (withVideo) setCamOff(false);
      localStreamRef.current = stream;
      const rtcSocket = io(RTC_URL, { auth: { token: getToken() }, transports: ["websocket", "polling"], reconnectionDelayMax: 5000, timeout: 10000 });
      socketRef.current = rtcSocket;
      rtcSocket.on("connect", () => rtcSocket.emit("rtc:join", { roomCode }));
      rtcSocket.on("rtc:peer-joined", ({ userId }) => {
        if (userId !== meId) createPeer(rtcSocket, userId, true);
      });
      rtcSocket.on("rtc:peer-left", ({ userId }) => {
        peersRef.current[userId]?.close();
        delete peersRef.current[userId];
        setPeers((prev) => { const next = { ...prev }; delete next[userId]; return next; });
      });
      rtcSocket.on("rtc:signal", async ({ fromUserId, data }) => {
        const pc = createPeer(rtcSocket, fromUserId, false);
        try {
          if (data.sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            if (data.sdp.type === "offer") {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              rtcSocket.emit("rtc:signal", { toUserId: fromUserId, data: { sdp: pc.localDescription } });
            }
          } else if (data.candidate) {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          }
        } catch { /* phase-2 shell */ }
      });
      setJoined(true);
      if (withVideo) setTimeout(() => { if (localVideoRef.current) localVideoRef.current.srcObject = stream; }, 50);
      toast(withVideo ? "Video joined (Phase 2 preview)" : "Voice joined (Phase 2 preview)", "success");
    } catch {
      toast(withVideo ? "Camera/microphone permission was denied." : "Microphone permission was denied.", "error");
    } finally {
      setJoining(false);
    }
  };

  const leave = () => {
    socketRef.current?.emit("rtc:leave");
    socketRef.current?.disconnect();
    socketRef.current = null;
    for (const pc of Object.values(peersRef.current)) pc.close();
    peersRef.current = {};
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    setPeers({});
    setJoined(false);
  };

  // Unmounting mid-call must release everything the Leave button does:
  // notify peers (rtc:leave), close every peer connection, stop the
  // local tracks, then drop the signaling socket. The old cleanup only
  // disconnected the socket, leaving peer connections dangling.
  useEffect(() => () => {
    try { socketRef.current?.emit("rtc:leave"); } catch { /* socket already gone */ }
    socketRef.current?.disconnect();
    socketRef.current = null;
    for (const pc of Object.values(peersRef.current)) {
      try { pc.close(); } catch { /* already closed */ }
    }
    peersRef.current = {};
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
  }, []);

  const toggleMute = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (track) {
      track.enabled = muted;
      setMuted(!muted);
    }
  };

  const toggleCam = async () => {
    if (camOff) {
      try {
        const videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
        const track = videoStream.getVideoTracks()[0];
        localStreamRef.current?.addTrack(track);
        if (localVideoRef.current) localVideoRef.current.srcObject = new MediaStream([track]);
        for (const pc of Object.values(peersRef.current)) {
          pc.addTrack(track, localStreamRef.current);
        }
        setCamOff(false);
      } catch {
        toast("Camera permission was denied.", "error");
      }
    } else {
      localStreamRef.current?.getVideoTracks().forEach((t) => t.stop());
      setCamOff(true);
    }
  };

  if (variant === "top") {
    return (
      <span className="room-voice-top">
        {!joined ? (
          <>
            <button type="button" onClick={() => join(false)} disabled={joining} className="room-icon-btn" aria-label="Join Voice" title="Voice call"><FiMic size={18} /></button>
            <button type="button" onClick={() => join(true)} disabled={joining} className="room-icon-btn" aria-label="Join Video" title="Video call"><FiVideo size={18} /></button>
          </>
        ) : (
          <>
            <button type="button" onClick={toggleMute} className="room-icon-btn is-live" aria-label="Toggle microphone" title="Microphone">{muted ? <FiMicOff size={18} /> : <FiMic size={18} />}</button>
            <button type="button" onClick={toggleCam} className="room-icon-btn is-live" aria-label="Toggle camera" title="Video">{camOff ? <FiVideoOff size={18} /> : <FiVideo size={18} />}</button>
            <button type="button" onClick={leave} className="room-icon-btn is-danger" aria-label="Leave call" title="Leave call"><FiPhoneOff size={18} /></button>
          </>
        )}
        {joined && !camOff && <video ref={localVideoRef} autoPlay muted playsInline className="room-local-video" />}
        {Object.keys(peers).map((uid) => (<audio key={uid} id={`rtc-audio-${uid}`} autoPlay />))}
      </span>
    );
  }
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 whitespace-nowrap text-sm font-bold uppercase tracking-wide text-white">
          <FiMic size={17} className="shrink-0 text-fuchsia-300" aria-hidden />
          Voice &amp; Video <span className="ml-1 whitespace-nowrap rounded bg-accent/25 px-1.5 py-0.5 text-[10px] font-bold text-accent">Phase 2</span>
        </h3>
        {!joined ? (
          <button onClick={join} disabled={joining} className="voice-join-btn">
            <FiMic /> Join Voice
          </button>
        ) : (
          <div className="flex gap-2">
            <button onClick={toggleMute} className="btn-ghost px-3 py-1.5 text-sm" aria-label="Toggle microphone">
              {muted ? <FiMicOff /> : <FiMic />}
            </button>
            <button onClick={toggleCam} className="btn-ghost px-3 py-1.5 text-sm" aria-label="Toggle camera">
              {camOff ? <FiVideoOff /> : <FiVideo />}
            </button>
            <button onClick={leave} className="btn-accent px-3 py-1.5 text-sm" aria-label="Leave voice">
              <FiPhoneOff />
            </button>
          </div>
        )}
      </div>
      {joined && (
        <div className="mt-3 space-y-2">
          {!camOff && (
            <video ref={localVideoRef} autoPlay muted playsInline className="w-full rounded-xl bg-black" />
          )}
          <p className="text-xs text-muted">
            {Object.keys(peers).length === 0
              ? "You are in the voice channel. Others will connect when they join."
              : `${Object.keys(peers).length} peer(s) connected.`}
          </p>
          {Object.keys(peers).map((uid) => (
            <audio key={uid} id={`rtc-audio-${uid}`} autoPlay />
          ))}
        </div>
      )}
      {!joined && (
        <p className="mt-2 text-xs text-muted">
          Optional and permission-based. Your mic/camera stay off until you join.
        </p>
      )}
    </div>
  );
}

export default memo(VoicePanel);
