// Last-room persistence for the reconnect feature (moved out of the
// room page verbatim, 2026-12-08).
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

export { saveLastRoom, clearLastRoom };
