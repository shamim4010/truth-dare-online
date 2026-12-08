const nodemailer = require("nodemailer");
const config = require("../config");

/**
 * Outgoing mail (password-reset emails) — three transports, one template.
 *
 * All real transports speak HTTPS because hosts like Render's free tier
 * BLOCK outbound SMTP ports 25/465/587 — the SMTP path can NEVER connect
 * from there (every send died with "Connection timeout"; it was never
 * an auth problem). Priority:
 *
 * 1. GMAIL API (the owner's chosen production transport). Used when
 *    GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET and GMAIL_REFRESH_TOKEN are
 *    all set: the refresh token is exchanged for a short-lived access
 *    token at Google's OAuth endpoint (cached in memory until ~1 minute
 *    before expiry), and the message is sent as a base64url-encoded raw
 *    MIME message via the Gmail API. The From address is GMAIL_SENDER,
 *    defaulting to MAIL_FROM || SMTP_USER — it must be the Gmail
 *    account the OAuth credentials authorise. NOTE: while the Google
 *    Cloud OAuth consent screen stays in "Testing" publishing status,
 *    Google expires refresh tokens after 7 days — publish the app to
 *    "In Production" so the refresh token keeps working.
 *
 * 2. BREVO (formerly Sendinblue) HTTPS API. Used when BREVO_API_KEY is
 *    set (and the Gmail API is not configured). The sender address
 *    (MAIL_FROM, falling back to SMTP_USER) must be a verified sender
 *    in the Brevo account.
 *
 * 3. SMTP via nodemailer (SMTP_HOST, SMTP_PORT default 587, SMTP_SECURE
 *    "true" for implicit TLS / port 465, SMTP_USER, SMTP_PASS,
 *    MAIL_FROM defaulting to SMTP_USER) — last fallback, for hosts that
 *    allow outbound SMTP, e.g. local dev.
 *
 * When NO transport is configured the mailer FAILS SOFT — it never
 * throws:
 *  - development: the message (including any reset link) is written to
 *    the server console so the flow can be tested end to end locally;
 *  - production: the attempt is logged as an error and reported as
 *    { sent: false } — the caller keeps answering the user with the
 *    generic response, so a missing mail setup can never crash a
 *    request or leak whether an account exists.
 */

let transporter = null;
if (config.mailEnabled) {
  transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    // Explicit, bounded timeouts. Nodemailer's defaults are minutes-long
    // (socketTimeout alone defaults to 10 min), so a stalled SMTP
    // connection could otherwise pin a socket — and, before the
    // forgot-password route stopped awaiting delivery, the HTTP
    // response itself — for many minutes.
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
}

function mailFrom() {
  return config.smtp.from || config.smtp.user || "no-reply@truthdare.local";
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * The one reset-email template, shared by all transports so the
 * subject and wording can never drift between them.
 */
function buildResetEmail(user, resetUrl) {
  const subject = "Reset your TRUTH & DARE password";
  const text = [
    `Hi ${user.username},`,
    "",
    "We received a request to reset the password for your TRUTH & DARE account.",
    "Open this link within 30 minutes to choose a new password:",
    "",
    resetUrl,
    "",
    "If you did not request this, you can ignore this email — your password will not change.",
  ].join("\n");
  const html = [
    `<p>Hi ${escapeHtml(user.username)},</p>`,
    "<p>We received a request to reset the password for your TRUTH &amp; DARE account.</p>",
    "<p>Open this link within 30 minutes to choose a new password:</p>",
    `<p><a href="${escapeHtml(resetUrl)}">${escapeHtml(resetUrl)}</a></p>`,
    "<p>If you did not request this, you can ignore this email — your password will not change.</p>",
  ].join("\n");
  return { subject, text, html };
}

function gmailFrom() {
  return config.gmail.sender || mailFrom();
}

function base64UrlEncode(str) {
  return Buffer.from(str, "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Build a raw RFC 2822 message (multipart/alternative: text + HTML)
 * for the Gmail API, which accepts the whole message base64url-encoded
 * in a single `raw` field. Body parts are base64 transfer-encoded so
 * non-ASCII content (e.g. Bangla usernames) survives intact.
 */
function buildMimeMessage(from, to, email) {
  const boundary = `td_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const b64 = (s) => Buffer.from(s, "utf8").toString("base64").replace(/(.{76})/g, "$1\r\n");
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${email.subject}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(email.text),
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(email.html),
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

/** fetch with a hard ~15s timeout, matching the other transports. */
async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// In-memory Gmail access-token cache: one token is reused across sends
// until ~1 minute before Google says it expires, so a burst of reset
// emails costs one token exchange, not one per email.
let gmailTokenCache = { token: "", expiresAt: 0 };

async function fetchGmailAccessToken() {
  const res = await fetchWithTimeout(config.gmail.tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.gmail.clientId,
      client_secret: config.gmail.clientSecret,
      refresh_token: config.gmail.refreshToken,
      grant_type: "refresh_token",
    }).toString(),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`Gmail token endpoint ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
  }
  const data = await res.json();
  const ttlMs = Math.max(0, (Number(data.expires_in) || 3600) - 60) * 1000;
  gmailTokenCache = { token: data.access_token, expiresAt: Date.now() + ttlMs };
  return gmailTokenCache.token;
}

async function gmailAccessToken(forceRefresh = false) {
  if (!forceRefresh && gmailTokenCache.token && gmailTokenCache.expiresAt > Date.now()) {
    return gmailTokenCache.token;
  }
  return fetchGmailAccessToken();
}

/** One Gmail API send attempt. Resolves the HTTP status; throws only on network/timeout errors. */
async function gmailSendOnce(user, email, accessToken) {
  const raw = base64UrlEncode(buildMimeMessage(gmailFrom(), user.email, email));
  const res = await fetchWithTimeout(config.gmail.apiUrl, {
    method: "POST",
    headers: {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ raw }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`Gmail API ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
    err.status = res.status;
    throw err;
  }
  return res.status;
}

/** Gmail API transport (preferred). Never rejects. */
async function sendViaGmail(user, email) {
  try {
    const token = await gmailAccessToken();
    try {
      await gmailSendOnce(user, email, token);
    } catch (err) {
      // A 401 means the cached token was revoked/expired early: drop
      // it, fetch a fresh one, and retry exactly once.
      if (!err || err.status !== 401) throw err;
      gmailTokenCache = { token: "", expiresAt: 0 };
      const fresh = await gmailAccessToken(true);
      await gmailSendOnce(user, email, fresh);
    }
    return { sent: true };
  } catch (err) {
    console.error(`[mailer] Failed to send password reset email to ${user.email}:`, err && err.message);
    return { sent: false };
  }
}

/** Brevo HTTPS API transport. Never rejects. */
async function sendViaBrevo(user, email) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(config.brevo.apiUrl, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "api-key": config.brevo.apiKey,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { email: mailFrom(), name: "TRUTH & DARE" },
        to: [{ email: user.email }],
        subject: email.subject,
        htmlContent: email.html,
        textContent: email.text,
      }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(`Brevo API ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}`);
    }
    return { sent: true };
  } catch (err) {
    console.error(`[mailer] Failed to send password reset email to ${user.email}:`, err && err.message);
    return { sent: false };
  } finally {
    clearTimeout(timer);
  }
}

/** SMTP (nodemailer) transport — fallback when no Brevo key. Never rejects. */
async function sendViaSmtp(user, email) {
  try {
    await transporter.sendMail({
      from: mailFrom(),
      to: user.email,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
    return { sent: true };
  } catch (err) {
    console.error(`[mailer] Failed to send password reset email to ${user.email}:`, err && err.message);
    return { sent: false };
  }
}

/**
 * Send the password-reset email. Resolves { sent: boolean } and never
 * rejects — delivery problems are the server's concern, not the user's.
 */
async function sendPasswordResetEmail(user, resetUrl) {
  const email = buildResetEmail(user, resetUrl);

  if (config.gmailEnabled) return sendViaGmail(user, email);

  if (config.brevo.apiKey) return sendViaBrevo(user, email);

  if (!transporter) {
    if (config.nodeEnv === "production") {
      console.error(
        `[mailer] No mail transport is configured (set GMAIL_CLIENT_ID/GMAIL_CLIENT_SECRET/GMAIL_REFRESH_TOKEN, or BREVO_API_KEY, or SMTP_HOST/SMTP_USER/SMTP_PASS) — password reset email for ${user.email} was NOT sent.`
      );
    } else {
      console.log(
        `[mailer] (dev — no mail transport configured) password reset email\n  to: ${user.email}\n  subject: ${email.subject}\n  link: ${resetUrl}`
      );
    }
    return { sent: false };
  }
  return sendViaSmtp(user, email);
}

module.exports = { sendPasswordResetEmail, mailFrom, buildResetEmail };
