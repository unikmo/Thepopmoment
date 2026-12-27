import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { closePool, query } from "../src/db.mjs";
import { startServer } from "../src/server.mjs";

const port = 39127;
const base = `http://127.0.0.1:${port}`;
const password = "test-admin-password";

process.env.HOST = "127.0.0.1";
process.env.PORT = String(port);
process.env.SITE_URL = base;
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgres://popmoment:popmoment@127.0.0.1:5432/thepopmoment_test";
process.env.UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "popmoment-uploads-"));
process.env.CLIPS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "popmoment-clips-"));
process.env.ADMIN_DASHBOARD_PASSWORD = password;
process.env.ADMIN_SESSION_SECRET = "test-session-secret-value";
process.env.COOKIE_SECURE = "false";
process.env.NODE_ENV = "test";
process.env.FFMPEG_PATH = "/usr/bin/ffmpeg";
process.env.SMTP_HOST = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASS = "";

function pngBytes() {
  return Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
}

function makeVideo(file, seconds = 20) {
  const result = spawnSync("/usr/bin/ffmpeg", [
    "-y", "-f", "lavfi", "-i", `color=c=navy:s=320x240:d=${seconds}`,
    "-c:v", "libx264", "-pix_fmt", "yuv420p", file,
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
}

async function json(pathname, options) {
  const response = await fetch(`${base}${pathname}`, options);
  const body = await response.json();
  return { response, body };
}

function cookieFrom(response) {
  const raw = response.headers.getSetCookie?.() || [];
  const header = raw[0] || response.headers.get("set-cookie") || "";
  return header.split(";")[0];
}

let server;

test.before(async () => {
  await query("DROP TABLE IF EXISTS footage, batch_items, batches, creatives, bookings, schema_migrations CASCADE");
  server = await startServer();
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closePool();
});

test("health, favicon, legal and SEO routes", async () => {
  const health = await json("/api/health");
  assert.equal(health.response.status, 200);
  assert.equal(health.body.ok, true);
  assert.equal(health.body.database, true);
  assert.equal(health.body.version, "1.0.0");

  for (const route of ["/", "/favicon.ico", "/imprint/", "/privacy/", "/terms/", "/sitemap.xml", "/robots.txt"]) {
    const response = await fetch(`${base}${route}`);
    assert.equal(response.status, 200, route);
  }

  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /\$778/);
  assert.match(home, /\$1,890/);
  assert.match(home, /Request booking/);
  assert.doesNotMatch(home, /Illustrative brand display\. Illustrative display only/);
  assert.match(home, /rel="icon"/);
  assert.doesNotMatch(home, /mailto:hello@thepopmoment.com\?subject=Times/);

  for (const route of ["/book", "/launch", "/contact"]) {
    const response = await fetch(`${base}${route}`, { redirect: "manual" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/#enquire");
  }
});

test("booking creation, validation, upload and order lookup", async () => {
  const invalid = await json("/api/bookings", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ company: "A", email: "bad", occasion: "x", package: "spotlight" }),
  });
  assert.equal(invalid.response.status, 400);

  const form = new FormData();
  form.set("package", "spotlight");
  form.set("daypart", "nighttime");
  form.set("company", "Northwind Labs");
  form.set("email", "hello@northwind.test");
  form.set("occasion", "Series A announcement");
  form.set("rush", "true");
  form.set("creative_prep_count", "1");
  form.set("creative", new Blob([pngBytes()], { type: "image/png" }), "creative.png");
  const created = await fetch(`${base}/api/bookings`, { method: "POST", body: form, headers: { Accept: "application/json" } });
  const payload = await created.json();
  assert.equal(created.status, 201);
  assert.match(payload.orderRef, /^PM-\d{8}-[A-Z0-9]{4}$/);
  assert.ok(payload.publicToken);

  const lookup = await json(`/api/orders/${payload.publicToken}`);
  assert.equal(lookup.response.status, 200);
  assert.equal(lookup.body.orderRef, payload.orderRef);
  assert.equal(lookup.body.status, "enquiry");
  assert.equal(lookup.body.daypart, "nighttime");

  const page = await fetch(`${base}/order/${payload.publicToken}?created=1`);
  const html = await page.text();
  assert.equal(page.status, 200);
  assert.match(html, new RegExp(payload.orderRef));
  assert.match(html, /Booking received/);

  const badFile = new FormData();
  badFile.set("package", "vip");
  badFile.set("company", "Bad File Co");
  badFile.set("email", "badfile@example.com");
  badFile.set("occasion", "Launch party");
  badFile.set("creative", new Blob([Buffer.from("not-media")], { type: "text/plain" }), "note.txt");
  const rejected = await fetch(`${base}/api/bookings`, { method: "POST", body: badFile, headers: { Accept: "application/json" } });
  assert.equal(rejected.status, 400);

  test.booking = payload;
});

test("admin auth guard, order updates, batches and playlist export", async () => {
  const blocked = await fetch(`${base}/admin`, { redirect: "manual" });
  assert.equal(blocked.status, 302);
  assert.equal(blocked.headers.get("location"), "/admin/login");

  const loginPage = await (await fetch(`${base}/admin/login`)).text();
  assert.doesNotMatch(loginPage, /Vercel/);
  assert.match(loginPage, /Open dashboard/);

  const failed = await fetch(`${base}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "password=wrong",
    redirect: "manual",
  });
  assert.equal(failed.status, 303);

  const login = await fetch(`${base}/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `password=${password}`,
    redirect: "manual",
  });
  assert.equal(login.status, 303);
  const cookie = cookieFrom(login);
  assert.match(cookie, /pop_moment_admin=/);

  const booking = test.booking;
  const row = (await query("SELECT id FROM bookings WHERE public_token = $1", [booking.publicToken])).rows[0];
  const update = await fetch(`${base}/admin/orders/${row.id}`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      status: "paid",
      payment_status: "paid",
      payment_reference: "manual-778",
      operator_notes: "Creative approved",
    }),
    redirect: "manual",
  });
  assert.equal(update.status, 303);

  const detail = await (await fetch(`${base}/admin/orders/${row.id}`, { headers: { Cookie: cookie } })).text();
  assert.match(detail, /Creative approved/);
  assert.match(detail, /paid/);

  const createdBatch = await fetch(`${base}/admin/batches`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      name: "Night batch",
      daypart: "nighttime",
      shoot_date: "2026-12-28",
      screen_name: "Broadway North",
      screen_city: "Times Square, New York",
      vantage_point: "Street-level opposite the screen",
    }),
    redirect: "manual",
  });
  assert.equal(createdBatch.status, 303);
  const batchUrl = createdBatch.headers.get("location");
  const batchId = batchUrl.split("/").pop();

  const added = await fetch(`${base}/admin/batches/${batchId}/items`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      booking_id: row.id,
      play_order: "1",
      scheduled_play_at: "2026-12-28T20:00",
    }),
    redirect: "manual",
  });
  assert.equal(added.status, 303);

  const csv = await fetch(`${base}/admin/batches/${batchId}/playlist.csv`, { headers: { Cookie: cookie } });
  const csvText = await csv.text();
  assert.equal(csv.status, 200);
  assert.match(csvText, /capture_start/);
  assert.match(csvText, new RegExp(booking.orderRef));
  assert.match(csvText, /,17,/);

  const playlist = await json(`/admin/batches/${batchId}/playlist.json`, { headers: { Cookie: cookie } });
  assert.equal(playlist.body.playlist[0].capture.durationSeconds, 17);
  assert.equal(playlist.body.playlist[0].orderRef, booking.orderRef);

  const zip = await fetch(`${base}/admin/batches/${batchId}/creatives.zip`, { headers: { Cookie: cookie } });
  assert.equal(zip.status, 200);
  assert.equal(zip.headers.get("content-type"), "application/zip");

  test.admin = { cookie, bookingId: row.id, batchId, publicToken: booking.publicToken, orderRef: booking.orderRef };
});

test("freelancer brief, footage upload, ffmpeg slice and client release", async () => {
  const { cookie, bookingId, batchId, publicToken, orderRef } = test.admin;
  const batch = (await query("SELECT freelancer_token FROM batches WHERE id = $1", [batchId])).rows[0];
  const brief = await fetch(`${base}/freelancer/${batch.freelancer_token}`);
  const briefHtml = await brief.text();
  assert.equal(brief.status, 200);
  assert.match(briefHtml, /17-second clip per ad/);
  assert.match(briefHtml, /1 second before and 1 second after/);
  assert.match(briefHtml, /Broadway North/);

  const rawPath = path.join(process.env.UPLOAD_DIR, "raw-source.mp4");
  makeVideo(rawPath, 20);
  const rawForm = new FormData();
  rawForm.set("kind", "raw");
  rawForm.set("footage", new Blob([fs.readFileSync(rawPath)], { type: "video/mp4" }), "raw-shoot.mp4");
  const uploaded = await fetch(`${base}/freelancer/${batch.freelancer_token}/upload`, { method: "POST", body: rawForm, redirect: "manual" });
  assert.equal(uploaded.status, 303);

  const raw = (await query("SELECT id FROM footage WHERE batch_id = $1 AND kind = 'raw'", [batchId])).rows[0];
  const sliced = await fetch(`${base}/admin/batches/${batchId}/slice`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ footage_id: raw.id, video_offset: "1" }),
    redirect: "manual",
  });
  assert.equal(sliced.status, 303);

  const clip = (await query("SELECT id FROM footage WHERE booking_id = $1 AND kind = 'clip' ORDER BY created_at DESC", [bookingId])).rows[0];
  assert.ok(clip);

  const before = await fetch(`${base}/order/${publicToken}/clips/${clip.id}`);
  assert.equal(before.status, 404);

  const released = await fetch(`${base}/admin/footage/${clip.id}/release`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/x-www-form-urlencoded" },
    body: "email=1",
    redirect: "manual",
  });
  assert.equal(released.status, 303);

  const order = await json(`/api/orders/${publicToken}`);
  assert.equal(order.body.status, "delivered");
  assert.equal(order.body.clipReleased, true);

  const download = await fetch(`${base}/order/${publicToken}/clips/${clip.id}?download=1`);
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-disposition") || "", new RegExp(orderRef));
  const bytes = Buffer.from(await download.arrayBuffer());
  assert.ok(bytes.length > 1000);
});
