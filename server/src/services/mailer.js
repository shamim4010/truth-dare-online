const nodemailer = require("nodemailer");
const config = require("../config");

/**
 * Outgoing mail (password-reset emails) — two transports, one template.
 *
 * PREFERRED: the Brevo (formerly Sendinblue) HTTPS API. When
 * BREVO_API_KEY is set, mail goes out as a plain HTTPS POST, which works
 * on hosts that block outbound SMTP ports — Render's free tier blocks
 * 25/465/587, so the SMTP path below can NEVER connect from there (every
 * send died with "Connection timeout"; it was never an auth problem).
 * The sender address (MAIL_FROM, falling back to SMTP_USER) must be a
 * verified sender in the Brevo account.
 *
 * FALLBACK: provider-agnostic SMTP via nodemailer (SMTP_HOST, SMTP_PORT
 * default 587, SMTP_SECURE "true" for implicit TLS / port 465,
 * SMTP_USER, SMTP_PASS, MAIL_FROM defaulting to SMTP_USER) — used only
 * when BREVO_API_KEY is unset, e.g. local dev or hosts that allow SMTP.
 *
 * When NEITHER transport is configured the mailer FAILS SOFT — it never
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
 * The one reset-email template, shared by both transports so the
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

/** Brevo HTTPS API transport (preferred). Never rejects. */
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

  if (config.brevo.apiKey) return sendViaBrevo(user, email);

  if (!transporter) {
    if (config.nodeEnv === "production") {
      console.error(
        `[mailer] No mail transport is configured (set BREVO_API_KEY, or SMTP_HOST/SMTP_USER/SMTP_PASS) — password reset email for ${user.email} was NOT sent.`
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
