require("dotenv").config();
const http = require("http");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { Server } = require("socket.io");

const config = require("./config");
const { initDb, db, migrateGuests } = require("./data");
const { socketAuth } = require("./middleware/auth");
const { registerSocketHandlers } = require("./socket");
const { seedAchievementDefs } = require("./services/progression");

// Last-resort process net: an async rejection or stray exception in
// request/socket code must be logged, never fatal — every live room is
// held in this process's memory, so a crash disconnects every player
// at once. (Socket handlers additionally shield themselves per-socket;
// see shieldSocketHandlers in socket/index.js.)
process.on("unhandledRejection", (err) => {
  console.error("[server] Unhandled rejection (process kept alive):", err && err.message);
});
process.on("uncaughtException", (err) => {
  console.error("[server] Uncaught exception (process kept alive):", err && err.message);
});

const authRoutes = require("./routes/auth");
const userRoutes = require("./routes/users");
const roomRoutes = require("./routes/rooms");
const adminRoutes = require("./routes/admin");
const tournamentRoutes = require("./routes/tournaments");
const settingsRoutes = require("./routes/settings");
const appSettings = require("./services/appSettings");
const { httpMaintenanceGate } = require("./middleware/maintenance");

async function main() {
  await initDb();
  // Split legacy guest accounts out of `users` into the `guests` collection
  // (idempotent; no-op after the first run).
  await migrateGuests();
  // Admin advanced settings into the in-process cache before any
  // request/socket handler can read them.
  await appSettings.loadSettings();
  await seedAchievementDefs();
  // Auto-seed the card pools on first boot (either data layer) so a fresh
  // deployment is playable immediately. `npm run seed` re-fills on demand.
  const { seedPoolsIfEmpty } = require("./seedPools");
  await seedPoolsIfEmpty();

  const app = express();
  if (config.nodeEnv === "production") app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    referrerPolicy: { policy: "no-referrer" },
  }));
  app.use(cors({
    origin(origin, cb) {
      if (!origin || config.clientUrls.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
  }));
  app.use(express.json({ limit: "3mb" }));

  const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false });
  // Admin-tunable (advanced settings); max as a function is read per
  // request, so panel changes apply without a restart.
  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: () => appSettings.getSettings().authRateLimitPer15Min, standardHeaders: true, legacyHeaders: false });
  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: () => appSettings.getSettings().loginRateLimitPer15Min, standardHeaders: true, legacyHeaders: false });
  const guestLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });
  app.use("/api", apiLimiter);
  // Write-abuse endpoints that create persistent records / admin work:
  // the global 300/min ceiling alone lets one client flood the report
  // queue or the tournament list, so these POSTs get an hourly budget.
  const reportLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
  const tournamentCreateLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
  app.post("/api/users/report", reportLimiter);
  app.post("/api/tournaments", tournamentCreateLimiter);
  app.use("/api/auth", authLimiter);
  app.use("/api/auth/login", loginLimiter);
  app.use("/api/auth/guest", guestLimiter);
  // Maintenance mode: login/logout only for non-admins (see middleware/maintenance.js).
  app.use("/api", httpMaintenanceGate);
  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/rooms", roomRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/tournaments", tournamentRoutes);
  app.use("/api/settings", settingsRoutes);

  app.get("/api/health", (req, res) => {
    res.json({ ok: true, dataLayer: db.mode, googleAuth: config.googleEnabled, time: Date.now() });
  });

  app.use((req, res) => res.status(404).json({ error: "Not found." }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error("[api] error:", err.message);
    res.status(500).json({ error: "Internal server error." });
  });

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: config.clientUrls,
      methods: ["GET", "POST"],
      credentials: true,
    },
    maxHttpBufferSize: 30 * 1024 * 1024, // Required by current video-proof limits; keep proof-specific validation in game.js.
  });

  app.set("io", io);

  if (config.useRedisAdapter && config.redisUrl) {
    console.log("[socket] REDIS adapter requested — install @socket.io/redis-adapter and configure REDIS_URL to enable horizontal scaling. Continuing single-process.");
  }

  io.use(socketAuth);
  registerSocketHandlers(io);

  server.listen(config.port, () => {
    console.log(`[server] TRUTH & DARE API + Socket.IO listening on :${config.port} (data layer: ${db.mode})`);
  });
}

main().catch((err) => {
  console.error("[server] Fatal:", err);
  process.exit(1);
});
