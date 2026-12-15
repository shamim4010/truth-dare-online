import { io } from "socket.io-client";
import { getToken } from "./api";

export const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:4000";

let socket = null;

export function getSocket() {
  const token = getToken();
  // Return the shared socket whenever the token matches — CONNECTED OR
  // NOT. The previous version destroyed and recreated the socket when it
  // was momentarily disconnected (network blip, server restart): the
  // removeAllListeners() wiped every handler mounted pages had registered
  // (the room page's room:update listener above all), and since those
  // pages never re-ran their effects, their screens silently froze until
  // a manual reload. A disconnected socket is socket.io's job to heal —
  // it reconnects with its listeners intact. Only a token CHANGE (login /
  // logout / account switch) justifies a fresh socket.
  if (socket && socket.auth.token === token) return socket;
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
  }
  socket = io(SOCKET_URL, {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
    randomizationFactor: 0.5,
    timeout: 10000,
  });
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
