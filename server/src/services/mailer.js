const nodemailer = require("nodemailer");
const config = require("../config");

/**
 * Outgoing mail — provider-agnostic SMTP (nodemailer).
 *
 * Configuration (env): SMTP_HOST, SMTP_PORT (default 587), SMTP_SECURE
 * ("true" for implicit TLS / port 465), SMTP_USER, SMTP_PASS, MAIL_FROM
 * (defaults to SMTP_USER).
 *
 * When SMTP is not configured the mailer FAILS SOFT — it never throws:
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

/**
 * Send the password-reset email. Resolves { sent: boolean } and never
 * rejects — delivery problems are the server's concern, not the user's.
 */
async function sendPasswordResetEmail(user, resetUrl) {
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

  if (!transporter) {
    if (config.nodeEnv === "production") {
      console.error(
        `[mailer] SMTP is not configured (set SMTP_HOST/SMTP_USER/SMTP_PASS) — password reset email for ${user.email} was NOT sent.`
      );
    } else {
      console.log(
        `[mailer] (dev — no SMTP configured) password reset email\n  to: ${user.email}\n  subject: ${subject}\n  link: ${resetUrl}`
      );
    }
    return { sent: false };
  }
  try {
    await transporter.sendMail({ from: mailFrom(), to: user.email, subject, text });
    return { sent: true };
  } catch (err) {
    console.error(`[mailer] Failed to send password reset email to ${user.email}:`, err && err.message);
    return { sent: false };
  }
}

module.exports = { sendPasswordResetEmail, mailFrom };
