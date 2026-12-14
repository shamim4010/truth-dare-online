const express = require("express");
const runtime = require("../socket/runtime");
const { wrapRouter } = require("../utils");
const { optionalAuth } = require("../middleware/auth");

const router = express.Router();

/** Live public rooms (from the authoritative runtime store).
 *  Listing follows the room's Public/Private choice (isPublic):
 *  private rooms never appear here, so their name and host do not leak.
 *  FINISHED rooms are excluded too — once a game ends the room record
 *  only lingers so the players inside can read the summary; it is no
 *  longer a live room anyone can discover or join (runtime.isActiveRoom).
 *  A public room may still carry a password — it gates seat joins, not
 *  listing — and publicRoomView exposes hasPassword for the lock badge. */
router.get("/public", optionalAuth, (req, res) => {
  const rooms = runtime
    .allRooms()
    .filter((r) => r.isPublic && runtime.isActiveRoom(r) && !runtime.isStaleRoom(r))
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
    activeRooms: rooms.filter((r) => runtime.isActiveRoom(r)).length,
    publicRooms: rooms.filter((r) => r.isPublic && runtime.isActiveRoom(r) && !runtime.isStaleRoom(r)).length,
    gamesInProgress: rooms.filter((r) => r.status === "playing").length,
  });
});

// Express 4: forward async rejections to the error middleware instead of
// hanging the request (see wrapRouter in ../utils). This file's handlers
// are sync, but the async optionalAuth middleware is wrapped too.
wrapRouter(router);

module.exports = router;
