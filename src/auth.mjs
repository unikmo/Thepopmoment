import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { config } from "./config.mjs";

export const ADMIN_COOKIE = "pop_moment_admin";

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ""));
  const right = Buffer.from(String(b || ""));
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function adminConfigured() {
  return Boolean(config.adminPassword && config.adminSessionSecret);
}

export function verifyAdminPassword(value) {
  return adminConfigured() && safeEqual(value, config.adminPassword);
}

function sign(payload) {
  return createHmac("sha256", config.adminSessionSecret).update(payload).digest("hex");
}

export function createSessionValue() {
  const exp = String(Date.now() + 12 * 60 * 60 * 1000);
  return `${exp}.${sign(`admin|${exp}`)}`;
}

export function verifySessionValue(value) {
  if (!adminConfigured() || !value) return false;
  const [exp, mac] = String(value).split(".");
  if (!exp || !mac) return false;
  if (Number(exp) < Date.now()) return false;
  return safeEqual(mac, sign(`admin|${exp}`));
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0) out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

export function sessionCookie(value, { clear = false } = {}) {
  const parts = [
    `${ADMIN_COOKIE}=${clear ? "" : encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${clear ? 0 : 60 * 60 * 12}`,
  ];
  if (config.cookieSecure) parts.push("Secure");
  return parts.join("; ");
}

export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString("hex");
}

export function orderRef(now = new Date()) {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let suffix = "";
  const buf = randomBytes(4);
  for (let i = 0; i < 4; i += 1) suffix += alphabet[buf[i] % alphabet.length];
  return `PM-${y}${m}${d}-${suffix}`;
}
