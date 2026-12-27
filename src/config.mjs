import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function bool(value, fallback = false) {
  if (value == null || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

export const config = {
  root,
  publicDir: path.join(root, "public"),
  get host() { return process.env.HOST || "127.0.0.1"; },
  get port() { return Number(process.env.PORT || 39117); },
  get nodeEnv() { return process.env.NODE_ENV || "development"; },
  get siteUrl() { return (process.env.SITE_URL || "https://thepopmoment.com").replace(/\/$/, ""); },
  get version() { return process.env.APP_VERSION || "1.0.0"; },
  get databaseUrl() { return process.env.DATABASE_URL || ""; },
  get uploadDir() { return process.env.UPLOAD_DIR || path.join(root, "data", "uploads"); },
  get clipsDir() { return process.env.CLIPS_DIR || path.join(root, "data", "clips"); },
  get ffmpegPath() { return process.env.FFMPEG_PATH || "/usr/bin/ffmpeg"; },
  get adminPassword() { return process.env.ADMIN_DASHBOARD_PASSWORD || ""; },
  get adminSessionSecret() { return process.env.ADMIN_SESSION_SECRET || ""; },
  get smtp() {
    return {
      host: process.env.SMTP_HOST || "",
      port: Number(process.env.SMTP_PORT || 465),
      secure: bool(process.env.SMTP_SECURE, true),
      user: process.env.SMTP_USER || "",
      pass: process.env.SMTP_PASS || "",
      from: process.env.SMTP_FROM || "The Pop Moment <hello@thepopmoment.com>",
    };
  },
  get operatorEmail() { return process.env.OPERATOR_EMAIL || "hello@thepopmoment.com"; },
  maxCreativeImageBytes: 15 * 1024 * 1024,
  maxCreativeVideoBytes: 50 * 1024 * 1024,
  maxFootageBytes: 800 * 1024 * 1024,
  get cookieSecure() {
    return bool(process.env.COOKIE_SECURE, (process.env.NODE_ENV || "") === "production");
  },
};

export const ORDER_STATUSES = [
  "enquiry",
  "approved",
  "paid",
  "batched",
  "scheduled",
  "filmed",
  "verified",
  "delivered",
  "cancelled",
];

export const PAYMENT_STATUSES = ["unpaid", "quote_sent", "paid", "waived"];
export const PACKAGES = ["spotlight", "vip"];
export const DAYPARTS = ["daytime", "nighttime", "both"];
export const PRINT_STATUSES = ["not_applicable", "pending", "in_production", "shipped", "delivered"];

export const PACKAGE_PRICES = { spotlight: 778, vip: 1890, rush: 250, creative: 295 };
