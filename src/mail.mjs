import nodemailer from "nodemailer";
import { config } from "./config.mjs";

export const MAIL_MAX_ATTEMPTS = 4;
export const MAIL_RETRY_BACKOFF_MS = [500, 1500, 3000];

function smtpReady() {
  return Boolean(config.smtp.host && config.smtp.from);
}

export function createSmtpTransport() {
  return nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function closeTransport(transporter) {
  try {
    transporter?.close?.();
  } catch {
    // Ignore close errors; the next attempt always opens a fresh connection.
  }
}

export function isPermanentMailError(error) {
  const code = String(error?.code || "");
  const responseCode = Number(error?.responseCode);
  const message = `${error?.message || ""} ${error?.response || ""} ${error?.reason || ""}`;
  if (code === "EAUTH") return true;
  if (responseCode >= 500 && responseCode <= 599) return true;
  if ([530, 534, 535].includes(responseCode)) return true;
  return /invalid login|authentication failed|username and password not accepted|5\d\d[\s-]/i.test(message);
}

export function isRetryableMailError(error) {
  if (!error || isPermanentMailError(error)) return false;
  const code = String(error.code || "");
  const responseCode = Number(error.responseCode);
  const message = `${error.message || ""} ${error.response || ""} ${error.reason || ""}`;
  if (responseCode >= 400 && responseCode < 500) return true;
  if ([
    "ECONNECTION",
    "ETIMEDOUT",
    "ESOCKET",
    "ECONNRESET",
    "ECONNREFUSED",
    "EPIPE",
    "ENOTFOUND",
    "EAI_AGAIN",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "ETLS",
    "ESOCKETTIMEDOUT",
  ].includes(code)) return true;
  return /wrong version number|tls_validate_record_header|SSL routines|TLS|socket hang up|ECONNRESET|ETIMEDOUT/i.test(message);
}

export async function sendMail({ to, subject, text }, options = {}) {
  if (!smtpReady()) {
    console.log(`[mail] skipped (SMTP not configured): ${subject} -> ${to}`);
    return { skipped: true };
  }

  const createTransport = options.createTransport || createSmtpTransport;
  const wait = options.sleep || sleep;
  const maxAttempts = options.maxAttempts || MAIL_MAX_ATTEMPTS;
  const backoff = options.backoffMs || MAIL_RETRY_BACKOFF_MS;
  let lastError;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const transporter = createTransport();
    try {
      await transporter.sendMail({ from: config.smtp.from, to, subject, text });
      closeTransport(transporter);
      if (attempt === 1) console.log(`[mail] sent: ${subject} -> ${to}`);
      else console.log(`[mail] sent on attempt ${attempt}/${maxAttempts}: ${subject} -> ${to}`);
      return { skipped: false, attempts: attempt };
    } catch (error) {
      lastError = error;
      closeTransport(transporter);
      const retryable = isRetryableMailError(error);
      console.error(`[mail] attempt ${attempt}/${maxAttempts} failed: ${subject} -> ${to}: ${error.message}`);
      if (!retryable || attempt === maxAttempts) break;
      const delay = backoff[attempt - 1] ?? backoff[backoff.length - 1] ?? 0;
      console.log(`[mail] retrying in ${delay}ms with a fresh SMTP connection`);
      await wait(delay);
    }
  }

  console.error(`[mail] giving up after retries: ${subject} -> ${to}: ${lastError?.message || "unknown error"}`);
  return { skipped: false, error: lastError?.message || "SMTP send failed", attempts: maxAttempts };
}

export async function sendBookingEmails(booking, options = {}) {
  const orderUrl = `${config.siteUrl}/order/${booking.public_token}`;
  const customer = [
    `Hello ${booking.company},`,
    "",
    "We received your Times Square booking request.",
    `Order reference: ${booking.order_ref}`,
    `Package: ${booking.package === "vip" ? "VIP Launch" : "Spotlight"}`,
    `Estimated total: $${(booking.estimated_total_cents / 100).toLocaleString("en-US")}`,
    "",
    "This is an enquiry, not a paid reservation. We will confirm the selected screen, creative specifications and timing before payment.",
    "",
    `Track your order and upload creative: ${orderUrl}`,
    "",
    "The Pop Moment",
  ].join("\n");
  const operator = [
    `New booking ${booking.order_ref}`,
    `Company: ${booking.company}`,
    `Email: ${booking.email}`,
    `Package: ${booking.package}`,
    `Daypart: ${booking.daypart}`,
    `Occasion: ${booking.occasion}`,
    `Estimated total cents: ${booking.estimated_total_cents}`,
    `Admin: ${config.siteUrl}/admin`,
  ].join("\n");
  await sendMail({ to: booking.email, subject: `Booking received · ${booking.order_ref}`, text: customer }, options);
  await sendMail({ to: config.operatorEmail, subject: `New enquiry ${booking.order_ref}`, text: operator }, options);
}

export async function sendDeliveryEmail(booking, options = {}) {
  const orderUrl = `${config.siteUrl}/order/${booking.public_token}`;
  await sendMail({
    to: booking.email,
    subject: `Your Pop Moment proof is ready · ${booking.order_ref}`,
    text: [
      `Hello ${booking.company},`,
      "",
      "Your verified Times Square proof clip is ready to download.",
      `Order reference: ${booking.order_ref}`,
      orderUrl,
      "",
      "The Pop Moment",
    ].join("\n"),
  }, options);
}
