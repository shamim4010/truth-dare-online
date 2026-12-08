/**
 * Room presence tracking: live socket sets per (room, user), the
 * offline-transition debounce timers and seat-release cancellation.
 * Split out of the original socket/index.js monolith (2026-12-08);
 * index.js remains the facade with the same exports. Behaviour is
 * identical — this file only groups the code.
 */

const roomSockets = new Map(); // `${code}:${userId}` -> Set<socketId>
const offlineTimers = new Map(); // `${code}:${userId}` -> timeout handle

function presenceKey(code, userId) {
  return `${code}:${userId}`;
}
function bindRoomSocket(socket, code) {
  if (!socket || !code || !socket.user) return;
  cancelOfflineTransition(code, socket.user.id);
  const key = presenceKey(code, socket.user.id);
  if (!roomSockets.has(key)) roomSockets.set(key, new Set());
  roomSockets.get(key).add(socket.id);
}
function unbindRoomSocket(socket, code) {
  if (!socket || !code || !socket.user) return 0;
  const key = presenceKey(code, socket.user.id);
  const set = roomSockets.get(key);
  if (!set) return 0;
  set.delete(socket.id);
  if (set.size === 0) roomSockets.delete(key);
  return set.size;
}
function hasLiveRoomSocket(code, userId) {
  const set = roomSockets.get(presenceKey(code, userId));
  return Boolean(set && set.size > 0);
}
function cancelOfflineTransition(code, userId) {
  const key = presenceKey(code, userId);
  const handle = offlineTimers.get(key);
  if (handle) {
    clearTimeout(handle);
    offlineTimers.delete(key);
  }
}
function dropRoomPresence(code, userId) {
  cancelOfflineTransition(code, userId);
  roomSockets.delete(presenceKey(code, userId));
}
function clearRoomPresence(code) {
  for (const key of [...roomSockets.keys()]) {
    if (key.startsWith(`${code}:`)) roomSockets.delete(key);
  }
  for (const key of [...offlineTimers.keys()]) {
    if (key.startsWith(`${code}:`)) {
      clearTimeout(offlineTimers.get(key));
      offlineTimers.delete(key);
    }
  }
}

const seatReleaseTimers = new Map(); // `${code}:${userId}` -> timeout handle
function cancelSeatRelease(code, userId) {
  const key = `${code}:${userId}`;
  const handle = seatReleaseTimers.get(key);
  if (handle) {
    clearTimeout(handle);
    seatReleaseTimers.delete(key);
  }
}

module.exports = {
  roomSockets, offlineTimers, presenceKey, bindRoomSocket, unbindRoomSocket,
  hasLiveRoomSocket, cancelOfflineTransition, dropRoomPresence,
  clearRoomPresence, cancelSeatRelease,
};
