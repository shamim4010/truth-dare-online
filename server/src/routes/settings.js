const express = require("express");
const appSettings = require("../services/appSettings");
const { wrapRouter } = require("../utils");

const router = express.Router();

// Public subset of the admin settings: announcement/maintenance banner,
// registration + guest gates, disabled modes and the room-size cap so
// the client can shape its UI. Enforcement is always server-side; this
// endpoint only informs the UI. No auth — it carries nothing private.
router.get("/public", async (req, res) => {
  res.json({ settings: appSettings.publicSettings() });
});

wrapRouter(router);

module.exports = router;
