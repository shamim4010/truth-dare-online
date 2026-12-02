require("dotenv").config();

const config = {
  port: parseInt(process.env.PORT || "4000", 10),
  nodeEnv: process.env.NODE_ENV || "development",
  mongoUri: process.env.MONGODB_URI || "",
  jwtSecret: process.env.JWT_SECRET || "dev-secret-change-me",
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  adminEmails: (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  clientUrls: (process.env.CLIENT_URL || "http://localhost:3000")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || "",
    callbackUrl:
      process.env.GOOGLE_CALLBACK_URL ||
      "http://localhost:4000/api/auth/google/callback",
  },
  redisUrl: process.env.REDIS_URL || "",
  useRedisAdapter: process.env.USE_REDIS_ADAPTER === "true",
  winScore: parseInt(process.env.WIN_SCORE || "50", 10),
  defaultSkipLimit: parseInt(process.env.DEFAULT_SKIP_LIMIT || "3", 10),
};

config.googleEnabled = Boolean(config.google.clientId && config.google.clientSecret);

module.exports = config;
