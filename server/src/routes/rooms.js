const express = require("express");
const runtime = require("../socket/runtime");
const { optionalAuth } = require("../middleware/auth");

const router = express.Router();

/** Live public rooms (from the authoritative runtime store).
 *  Private rooms — unlisted or password-protected — never appear here:
 *  their name and host must not leak into any global list. */
router.get("/public", optionalAuth, (req, res) => {
  const rooms = runtime
    .allRooms()
    .filter((r) => r.isPublic && !r.passwordHash)
    .map((r) => runtime.publicRoomView(r));
  res.json({ rooms });
});

/** Live info for one room (used by the join-by-link page). */
router.get("/:code", optionalAuth, (req, res) => {
  const room = runtime.getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: "Room not found." });
  res.json({ room: runtime.publicRoomView(room) });
});

/** Platform presence + live counts for the dashboard. */
router.get("/meta/stats", optionalAuth, (req, res) => {
  const rooms = runtime.allRooms();
  res.json({
    onlinePlayers: runtime.userSockets.size,
    activeRooms: rooms.length,
    publicRooms: rooms.filter((r) => r.isPublic).length,
    gamesInProgress: rooms.filter((r) => r.status === "playing").length,
  });
});

module.exports = router;
