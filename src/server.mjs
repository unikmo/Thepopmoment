import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { config, ORDER_STATUSES, PAYMENT_STATUSES, PRINT_STATUSES } from "./config.mjs";
import { migrate, pingDatabase, query } from "./db.mjs";
import {
  ADMIN_COOKIE,
  adminConfigured,
  createSessionValue,
  orderRef,
  parseCookies,
  randomToken,
  sessionCookie,
  verifyAdminPassword,
  verifySessionValue,
} from "./auth.mjs";
import { ensureDirs, parseMultipart, safeJoin, saveCreative, saveFootage, zipStore } from "./files.mjs";
import { buildSliceCommand, captureWindow, cutList, runFfmpeg, sliceOffsetSeconds } from "./ffmpeg.mjs";
import { sendBookingEmails, sendDeliveryEmail } from "./mail.mjs";
import { validateBooking } from "./validate.mjs";
import { nyLocalToIso } from "./time.mjs";
import { businessHome, businessLegal, businessTitle, legalBody, publicPage } from "./site.mjs";
import {
  adminBatchPage,
  adminBatchesPage,
  adminLoginPage,
  adminOrderPage,
  adminOrdersPage,
  freelancerPage,
  orderPage,
} from "./pages.mjs";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".zip": "application/zip",
};

const bookingHits = new Map();

function securityHeaders(extra = {}) {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    ...extra,
  };
}

function send(res, status, body, headers = {}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(body ?? "");
  res.writeHead(status, securityHeaders({ "Content-Length": payload.length, ...headers }));
  res.end(payload);
}

function json(res, status, data) {
  send(res, status, JSON.stringify(data), { "Content-Type": "application/json; charset=utf-8" });
}

function html(res, status, body) {
  send(res, status, body, { "Content-Type": "text/html; charset=utf-8" });
}

function redirect(res, location, status = 302) {
  send(res, status, "", { Location: location });
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("Request too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function readForm(req) {
  const type = req.headers["content-type"] || "";
  if (type.includes("application/json")) {
    const raw = await readBody(req);
    return { fields: JSON.parse(raw.toString("utf8") || "{}"), files: [] };
  }
  if (type.includes("multipart/form-data")) {
    return parseMultipart(req, { maxFileBytes: config.maxFootageBytes });
  }
  const raw = await readBody(req);
  return { fields: Object.fromEntries(new URLSearchParams(raw.toString("utf8"))), files: [] };
}

function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
}

function rateLimitBooking(ip) {
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const hits = (bookingHits.get(ip) || []).filter((stamp) => now - stamp < windowMs);
  if (hits.length >= 20) return false;
  hits.push(now);
  bookingHits.set(ip, hits);
  return true;
}

function isAdmin(req) {
  return verifySessionValue(parseCookies(req.headers.cookie)[ADMIN_COOKIE]);
}

function requireAdmin(req, res) {
  if (isAdmin(req)) return true;
  if ((req.headers.accept || "").includes("application/json") || req.url.startsWith("/api/")) {
    json(res, 401, { error: "Unauthorized" });
  } else {
    redirect(res, "/admin/login");
  }
  return false;
}

function serveStatic(res, filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
  const ext = path.extname(filePath).toLowerCase();
  send(res, 200, fs.readFileSync(filePath), { "Content-Type": MIME[ext] || "application/octet-stream" });
  return true;
}

function sendFile(res, filePath, { downloadName, mime } = {}) {
  if (!fs.existsSync(filePath)) return false;
  const headers = { "Content-Type": mime || MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" };
  if (downloadName) headers["Content-Disposition"] = `attachment; filename="${downloadName.replaceAll('"', "")}"`;
  send(res, 200, fs.readFileSync(filePath), headers);
  return true;
}

function footagePath(file) {
  if (file.clip_stored_name) {
    const clipPath = safeJoin(config.clipsDir, file.clip_stored_name);
    if (fs.existsSync(clipPath)) return clipPath;
    const uploadedClip = safeJoin(config.uploadDir, file.clip_stored_name);
    if (fs.existsSync(uploadedClip)) return uploadedClip;
  }
  return safeJoin(config.uploadDir, file.stored_name);
}

async function uniqueOrderRef() {
  for (let i = 0; i < 8; i += 1) {
    const ref = orderRef();
    const existing = await query("SELECT 1 FROM bookings WHERE order_ref = $1", [ref]);
    if (!existing.rowCount) return ref;
  }
  throw new Error("Could not allocate an order reference");
}

async function getBookingByToken(token) {
  const result = await query("SELECT * FROM bookings WHERE public_token = $1", [token]);
  return result.rows[0] || null;
}

async function getBookingById(id) {
  const result = await query("SELECT * FROM bookings WHERE id = $1", [id]);
  return result.rows[0] || null;
}

async function creativesFor(bookingId) {
  return (await query("SELECT * FROM creatives WHERE booking_id = $1 ORDER BY created_at", [bookingId])).rows;
}

async function releasedClips(bookingId) {
  return (await query("SELECT * FROM footage WHERE booking_id = $1 AND released = TRUE AND (clip_stored_name IS NOT NULL OR kind = 'clip') ORDER BY created_at", [bookingId])).rows;
}

async function batchItems(batchId) {
  return (await query(
    `SELECT batch_items.*, bookings.order_ref, bookings.company, bookings.package, bookings.public_token
     FROM batch_items JOIN bookings ON bookings.id = batch_items.booking_id
     WHERE batch_items.batch_id = $1 ORDER BY play_order`,
    [batchId],
  )).rows;
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

async function handleBookingCreate(req, res) {
  if (!rateLimitBooking(clientIp(req))) return json(res, 429, { error: "Too many booking requests. Please try again later." });
  const { fields, files } = await readForm(req);
  const checked = validateBooking(fields);
  if (checked.error) return json(res, 400, { error: checked.error });
  const creativeFiles = files.filter((file) => file.field === "creative" || file.field === "creative_file");
  const maxCreatives = checked.value.package === "vip" ? 2 : 1;
  if (creativeFiles.length > maxCreatives) return json(res, 400, { error: `This package accepts at most ${maxCreatives} creative file(s).` });

  const id = randomUUID();
  const token = randomToken();
  const ref = await uniqueOrderRef();
  const booking = {
    id,
    order_ref: ref,
    public_token: token,
    ...checked.value,
    creative_prep_count: checked.value.creativePrepCount,
    estimated_total_cents: checked.value.estimatedTotalCents,
    print_status: checked.value.printStatus,
  };

  await query(
    `INSERT INTO bookings (id, order_ref, public_token, company, email, occasion, package, daypart, rush, creative_prep_count, estimated_total_cents, print_status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id, ref, token, booking.company, booking.email, booking.occasion, booking.package, booking.daypart, booking.rush, booking.creative_prep_count, booking.estimated_total_cents, booking.print_status],
  );

  for (const file of creativeFiles) {
    const saved = saveCreative(file);
    await query(
      "INSERT INTO creatives (id, booking_id, original_name, stored_name, mime_type, size_bytes) VALUES ($1,$2,$3,$4,$5,$6)",
      [randomUUID(), id, saved.originalName, saved.storedName, saved.mimeType, saved.sizeBytes],
    );
  }

  const stored = await getBookingById(id);
  await sendBookingEmails(stored);
  const orderUrl = `/order/${token}?created=1`;
  const accept = req.headers.accept || "";
  if (accept.includes("text/html") && !accept.includes("application/json")) {
    return redirect(res, orderUrl, 303);
  }
  return json(res, 201, { ok: true, orderRef: ref, publicToken: token, orderUrl, status: stored.status });
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.length > 1 && pathname.endsWith("/")) pathname = pathname.slice(0, -1);

  if (req.method === "GET" && (pathname === "/book" || pathname === "/launch" || pathname === "/contact" || pathname === "/startup-launch")) {
    return redirect(res, "/#enquire");
  }

  if (req.method === "GET" && pathname === "/api/health") {
    const database = await pingDatabase();
    return json(res, database ? 200 : 503, {
      ok: database,
      brand: "the_pop_moment",
      version: config.version,
      database,
      bookingReady: database,
    });
  }

  if (req.method === "GET" && pathname === "/") {
    return html(res, 200, publicPage(businessTitle, businessHome, "/", true));
  }
  if (req.method === "GET" && (pathname === "/imprint" || pathname === "/privacy" || pathname === "/terms")) {
    const key = pathname;
    return html(res, 200, publicPage(`${businessLegal[key].title} | The Pop Moment`, legalBody(key), `${key}/`));
  }
  if (req.method === "GET" && pathname === "/robots.txt") {
    return send(res, 200, "User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /order\nDisallow: /freelancer\nSitemap: https://thepopmoment.com/sitemap.xml\n", { "Content-Type": "text/plain; charset=utf-8" });
  }
  if (req.method === "GET" && pathname === "/sitemap.xml") {
    const urls = ["/", "/imprint/", "/privacy/", "/terms/"].map((item) => `<url><loc>https://thepopmoment.com${item}</loc></url>`).join("");
    return send(res, 200, `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`, { "Content-Type": "application/xml; charset=utf-8" });
  }

  if (req.method === "POST" && pathname === "/api/bookings") return handleBookingCreate(req, res);

  const orderMatch = pathname.match(/^\/order\/([a-f0-9]+)$/);
  if (req.method === "GET" && orderMatch) {
    const booking = await getBookingByToken(orderMatch[1]);
    if (!booking) return html(res, 404, publicPage("Order not found | The Pop Moment", legalBody("/not-found"), "/"));
    return html(res, 200, orderPage({
      booking,
      creatives: await creativesFor(booking.id),
      clips: booking.clip_released || booking.status === "delivered" ? await releasedClips(booking.id) : [],
      created: url.searchParams.get("created") === "1",
    }));
  }

  const orderApi = pathname.match(/^\/api\/orders\/([a-f0-9]+)$/);
  if (req.method === "GET" && orderApi) {
    const booking = await getBookingByToken(orderApi[1]);
    if (!booking) return json(res, 404, { error: "Order not found" });
    return json(res, 200, {
      orderRef: booking.order_ref,
      status: booking.status,
      paymentStatus: booking.payment_status,
      package: booking.package,
      daypart: booking.daypart,
      company: booking.company,
      clipReleased: booking.clip_released,
    });
  }

  const orderCreative = pathname.match(/^\/order\/([a-f0-9]+)\/creative$/);
  if (req.method === "POST" && orderCreative) {
    const booking = await getBookingByToken(orderCreative[1]);
    if (!booking) return json(res, 404, { error: "Order not found" });
    const { files } = await readForm(req);
    const file = files.find((item) => item.field === "creative") || files[0];
    if (!file) return html(res, 400, "Creative file required");
    const saved = saveCreative(file);
    await query(
      "INSERT INTO creatives (id, booking_id, original_name, stored_name, mime_type, size_bytes) VALUES ($1,$2,$3,$4,$5,$6)",
      [randomUUID(), booking.id, saved.originalName, saved.storedName, saved.mimeType, saved.sizeBytes],
    );
    return redirect(res, `/order/${booking.public_token}`, 303);
  }

  const orderCreativeFile = pathname.match(/^\/order\/([a-f0-9]+)\/creative\/([0-9a-f-]+)$/);
  if (req.method === "GET" && orderCreativeFile) {
    const booking = await getBookingByToken(orderCreativeFile[1]);
    if (!booking) return send(res, 404, "Not found");
    const file = (await query("SELECT * FROM creatives WHERE id = $1 AND booking_id = $2", [orderCreativeFile[2], booking.id])).rows[0];
    if (!file) return send(res, 404, "Not found");
    return sendFile(res, safeJoin(config.uploadDir, file.stored_name), { mime: file.mime_type, downloadName: file.original_name }) || send(res, 404, "Not found");
  }

  const orderClip = pathname.match(/^\/order\/([a-f0-9]+)\/clips\/([0-9a-f-]+)$/);
  if (req.method === "GET" && orderClip) {
    const booking = await getBookingByToken(orderClip[1]);
    if (!booking) return send(res, 404, "Not found");
    const clip = (await query("SELECT * FROM footage WHERE id = $1 AND booking_id = $2 AND released = TRUE", [orderClip[2], booking.id])).rows[0];
    if (!clip) return send(res, 404, "Not found");
    return sendFile(res, footagePath(clip), {
      mime: "video/mp4",
      downloadName: url.searchParams.get("download") ? `${booking.order_ref}-proof.mp4` : undefined,
    }) || send(res, 404, "Not found");
  }

  if (pathname === "/admin/login" && req.method === "GET") {
    return html(res, 200, adminLoginPage({ error: url.searchParams.get("error") === "invalid", configured: adminConfigured() }));
  }
  if (pathname === "/admin/login" && req.method === "POST") {
    const { fields } = await readForm(req);
    if (!verifyAdminPassword(fields.password)) return redirect(res, "/admin/login?error=invalid", 303);
    return send(res, 303, "", { Location: "/admin", "Set-Cookie": sessionCookie(createSessionValue()) });
  }
  if (pathname === "/admin/logout" && req.method === "POST") {
    return send(res, 303, "", { Location: "/admin/login", "Set-Cookie": sessionCookie("", { clear: true }) });
  }

  if (pathname.startsWith("/admin") || pathname.startsWith("/api/admin")) {
    if (!requireAdmin(req, res)) return;
  }

  if (req.method === "GET" && pathname === "/admin") {
    const filters = {
      status: url.searchParams.get("status") || "",
      package: url.searchParams.get("package") || "",
      daypart: url.searchParams.get("daypart") || "",
      payment: url.searchParams.get("payment") || "",
    };
    const clauses = [];
    const params = [];
    if (filters.status) { params.push(filters.status); clauses.push(`status = $${params.length}`); }
    if (filters.package) { params.push(filters.package); clauses.push(`package = $${params.length}`); }
    if (filters.daypart) { params.push(filters.daypart); clauses.push(`daypart = $${params.length}`); }
    if (filters.payment) { params.push(filters.payment); clauses.push(`payment_status = $${params.length}`); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const orders = (await query(`SELECT * FROM bookings ${where} ORDER BY created_at DESC LIMIT 200`, params)).rows;
    const metrics = {
      enquiries: Number((await query("SELECT count(*) FROM bookings WHERE status = 'enquiry'")).rows[0].count),
      ready: Number((await query("SELECT count(*) FROM bookings WHERE status IN ('approved','paid')")).rows[0].count),
    };
    return html(res, 200, adminOrdersPage({ orders, filters, metrics }));
  }

  const adminOrder = pathname.match(/^\/admin\/orders\/([0-9a-f-]+)$/);
  if (adminOrder && req.method === "GET") {
    const booking = await getBookingById(adminOrder[1]);
    if (!booking) return html(res, 404, "Order not found");
    const footage = (await query("SELECT * FROM footage WHERE booking_id = $1 ORDER BY created_at DESC", [booking.id])).rows;
    const batches = (await query("SELECT batches.* FROM batches JOIN batch_items ON batch_items.batch_id = batches.id WHERE batch_items.booking_id = $1", [booking.id])).rows;
    return html(res, 200, adminOrderPage({ booking, creatives: await creativesFor(booking.id), footage, batches }));
  }
  if (adminOrder && req.method === "POST") {
    const booking = await getBookingById(adminOrder[1]);
    if (!booking) return html(res, 404, "Order not found");
    const { fields } = await readForm(req);
    if (fields.status && !ORDER_STATUSES.includes(fields.status)) return html(res, 400, "Invalid status");
    if (fields.payment_status && !PAYMENT_STATUSES.includes(fields.payment_status)) return html(res, 400, "Invalid payment status");
    if (fields.print_status && !PRINT_STATUSES.includes(fields.print_status)) return html(res, 400, "Invalid print status");
    await query(
      `UPDATE bookings SET status = $2, payment_status = $3, payment_link = $4, payment_reference = $5, operator_notes = $6,
        print_status = $7, shipping_name = $8, shipping_address = $9, shipping_city = $10, shipping_postal = $11, shipping_country = $12,
        tracking_number = $13, updated_at = now() WHERE id = $1`,
      [
        booking.id,
        fields.status || booking.status,
        fields.payment_status || booking.payment_status,
        fields.payment_link || null,
        fields.payment_reference || null,
        fields.operator_notes || null,
        fields.print_status || booking.print_status,
        fields.shipping_name || null,
        fields.shipping_address || null,
        fields.shipping_city || null,
        fields.shipping_postal || null,
        fields.shipping_country || null,
        fields.tracking_number || null,
      ],
    );
    return redirect(res, `/admin/orders/${booking.id}`, 303);
  }

  if (req.method === "GET" && pathname === "/admin/batches") {
    const batches = (await query(`SELECT batches.*, count(batch_items.id)::int AS item_count FROM batches LEFT JOIN batch_items ON batch_items.batch_id = batches.id GROUP BY batches.id ORDER BY shoot_date DESC, created_at DESC`)).rows;
    const eligible = (await query("SELECT * FROM bookings WHERE status IN ('approved','paid','batched') ORDER BY created_at")).rows;
    return html(res, 200, adminBatchesPage({ batches, eligible }));
  }
  if (req.method === "POST" && pathname === "/admin/batches") {
    const { fields } = await readForm(req);
    if (!fields.name || !fields.shoot_date || !fields.screen_name || !["daytime", "nighttime"].includes(fields.daypart)) {
      return html(res, 400, "Batch name, daypart, shoot date and screen are required");
    }
    const id = randomUUID();
    await query(
      `INSERT INTO batches (id, name, daypart, shoot_date, screen_name, screen_city, screen_location, vantage_point, freelancer_token)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [id, fields.name, fields.daypart, fields.shoot_date, fields.screen_name, fields.screen_city || null, fields.screen_location || null, fields.vantage_point || null, randomToken()],
    );
    return redirect(res, `/admin/batches/${id}`, 303);
  }

  const adminBatch = pathname.match(/^\/admin\/batches\/([0-9a-f-]+)$/);
  if (adminBatch && req.method === "GET") {
    const batch = (await query("SELECT * FROM batches WHERE id = $1", [adminBatch[1]])).rows[0];
    if (!batch) return html(res, 404, "Batch not found");
    const items = await batchItems(batch.id);
    const eligible = (await query(
      `SELECT * FROM bookings WHERE status IN ('approved','paid','batched','scheduled')
       AND (daypart = $1 OR daypart = 'both')
       AND id NOT IN (SELECT booking_id FROM batch_items WHERE batch_id = $2)
       ORDER BY created_at`,
      [batch.daypart, batch.id],
    )).rows;
    const footage = (await query("SELECT * FROM footage WHERE batch_id = $1 ORDER BY created_at DESC", [batch.id])).rows;
    return html(res, 200, adminBatchPage({ batch, items, eligible, footage }));
  }
  if (adminBatch && req.method === "POST") {
    const { fields } = await readForm(req);
    await query(
      `UPDATE batches SET blindspot_campaign_ref=$2, proof_of_play_notes=$3, freelancer_name=$4, freelancer_email=$5, freelancer_phone=$6,
        shoot_window_start=$7, shoot_window_end=$8, vantage_instructions=$9, freelancer_notes=$10, updated_at=now() WHERE id=$1`,
      [
        adminBatch[1],
        fields.blindspot_campaign_ref || null,
        fields.proof_of_play_notes || null,
        fields.freelancer_name || null,
        fields.freelancer_email || null,
        fields.freelancer_phone || null,
        fields.shoot_window_start ? nyLocalToIso(fields.shoot_window_start) : null,
        fields.shoot_window_end ? nyLocalToIso(fields.shoot_window_end) : null,
        fields.vantage_instructions || null,
        fields.freelancer_notes || null,
      ],
    );
    return redirect(res, `/admin/batches/${adminBatch[1]}`, 303);
  }

  const addItem = pathname.match(/^\/admin\/batches\/([0-9a-f-]+)\/items$/);
  if (addItem && req.method === "POST") {
    const { fields } = await readForm(req);
    const booking = await getBookingById(fields.booking_id);
    if (!booking) return html(res, 400, "Order not found");
    const playOrder = Number(fields.play_order || 1);
    const playAt = nyLocalToIso(fields.scheduled_play_at);
    if (!Number.isInteger(playOrder) || playOrder < 1 || !playAt) return html(res, 400, "Play order and scheduled time are required");
    await query(
      "INSERT INTO batch_items (id, batch_id, booking_id, play_order, scheduled_play_at) VALUES ($1,$2,$3,$4,$5)",
      [randomUUID(), addItem[1], booking.id, playOrder, playAt],
    );
    await query("UPDATE bookings SET status = CASE WHEN status IN ('approved','paid') THEN 'batched' ELSE status END, updated_at = now() WHERE id = $1", [booking.id]);
    return redirect(res, `/admin/batches/${addItem[1]}`, 303);
  }

  const updateItem = pathname.match(/^\/admin\/batches\/([0-9a-f-]+)\/items\/([0-9a-f-]+)$/);
  if (updateItem && req.method === "POST") {
    const { fields } = await readForm(req);
    await query("UPDATE batch_items SET play_order = $2, scheduled_play_at = $3 WHERE id = $1 AND batch_id = $4", [
      updateItem[2],
      Number(fields.play_order),
      nyLocalToIso(fields.scheduled_play_at),
      updateItem[1],
    ]);
    return redirect(res, `/admin/batches/${updateItem[1]}`, 303);
  }

  const playlistCsv = pathname.match(/^\/admin\/batches\/([0-9a-f-]+)\/playlist\.csv$/);
  if (playlistCsv && req.method === "GET") {
    const batch = (await query("SELECT * FROM batches WHERE id = $1", [playlistCsv[1]])).rows[0];
    if (!batch) return send(res, 404, "Not found");
    const items = await batchItems(batch.id);
    const cuts = cutList(items);
    const header = ["play_order", "order_ref", "company", "package", "scheduled_play_at", "play_end", "capture_start", "capture_end", "duration_seconds", "creative_files"];
    const lines = [header.join(",")];
    for (let i = 0; i < items.length; i += 1) {
      const creatives = await creativesFor(items[i].booking_id);
      lines.push([
        items[i].play_order,
        items[i].order_ref,
        items[i].company,
        items[i].package,
        cuts[i].playStart,
        cuts[i].playEnd,
        cuts[i].captureStart,
        cuts[i].captureEnd,
        17,
        creatives.map((file) => file.original_name).join(" | "),
      ].map(csvEscape).join(","));
    }
    return send(res, 200, lines.join("\n"), {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${batch.name.replaceAll(/[^\w.-]+/g, "_")}-blindspot.csv"`,
    });
  }

  const playlistJson = pathname.match(/^\/admin\/batches\/([0-9a-f-]+)\/playlist\.json$/);
  if (playlistJson && req.method === "GET") {
    const batch = (await query("SELECT * FROM batches WHERE id = $1", [playlistJson[1]])).rows[0];
    if (!batch) return send(res, 404, "Not found");
    const items = await batchItems(batch.id);
    const playlist = [];
    for (const item of items) {
      playlist.push({
        playOrder: item.play_order,
        orderRef: item.order_ref,
        company: item.company,
        package: item.package,
        scheduledPlayAt: item.scheduled_play_at,
        capture: captureWindow(item.scheduled_play_at),
        creatives: (await creativesFor(item.booking_id)).map((file) => file.original_name),
      });
    }
    return json(res, 200, {
      batch: {
        name: batch.name,
        daypart: batch.daypart,
        shootDate: batch.shoot_date,
        screenName: batch.screen_name,
        screenCity: batch.screen_city,
        screenLocation: batch.screen_location,
        vantagePoint: batch.vantage_point,
        blindspotCampaignRef: batch.blindspot_campaign_ref,
      },
      captureSpec: "Catch 1 second before and 1 second after each 15-second ad (17-second clip per ad).",
      playlist,
    });
  }

  const creativesZip = pathname.match(/^\/admin\/batches\/([0-9a-f-]+)\/creatives\.zip$/);
  if (creativesZip && req.method === "GET") {
    const items = await batchItems(creativesZip[1]);
    const entries = [];
    for (const item of items) {
      const creatives = await creativesFor(item.booking_id);
      creatives.forEach((file, index) => {
        const ext = path.extname(file.stored_name);
        entries.push({
          name: `${String(item.play_order).padStart(2, "0")}-${item.order_ref}-${index + 1}${ext}`,
          data: fs.readFileSync(safeJoin(config.uploadDir, file.stored_name)),
        });
      });
    }
    return send(res, 200, zipStore(entries), {
      "Content-Type": "application/zip",
      "Content-Disposition": "attachment; filename=\"blindspot-creatives.zip\"",
    });
  }

  const batchFootage = pathname.match(/^\/admin\/batches\/([0-9a-f-]+)\/footage$/);
  if (batchFootage && req.method === "POST") {
    const { fields, files } = await readForm(req);
    const file = files.find((item) => item.field === "footage") || files[0];
    if (!file) return html(res, 400, "Footage file required");
    const saved = saveFootage(file);
    const kind = fields.kind === "clip" ? "clip" : "raw";
    await query(
      "INSERT INTO footage (id, batch_id, booking_id, kind, original_name, stored_name, mime_type, size_bytes, clip_stored_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [randomUUID(), batchFootage[1], fields.booking_id || null, kind, saved.originalName, saved.storedName, saved.mimeType, saved.sizeBytes, kind === "clip" ? saved.storedName : null],
    );
    if (fields.booking_id) {
      await query("UPDATE bookings SET status = CASE WHEN status IN ('batched','scheduled') THEN 'filmed' ELSE status END, updated_at = now() WHERE id = $1", [fields.booking_id]);
    }
    return redirect(res, `/admin/batches/${batchFootage[1]}`, 303);
  }

  const sliceRoute = pathname.match(/^\/admin\/batches\/([0-9a-f-]+)\/slice$/);
  if (sliceRoute && req.method === "POST") {
    const { fields } = await readForm(req);
    const raw = (await query("SELECT * FROM footage WHERE id = $1 AND batch_id = $2 AND kind = 'raw'", [fields.footage_id, sliceRoute[1]])).rows[0];
    if (!raw) return html(res, 400, "Raw footage not found");
    const items = await batchItems(sliceRoute[1]);
    const targets = fields.booking_id ? items.filter((item) => item.booking_id === fields.booking_id) : items;
    if (!targets.length) return html(res, 400, "No ads to slice");
    const firstCapture = captureWindow(items[0].scheduled_play_at).captureStart;
    for (const item of targets) {
      const window = captureWindow(item.scheduled_play_at);
      let startSeconds;
      if (fields.in_point && fields.booking_id) startSeconds = sliceOffsetSeconds({ explicitOffset: fields.in_point });
      else if (fields.video_offset !== undefined && fields.video_offset !== "") {
        const base = Number(fields.video_offset);
        const delta = (new Date(window.captureStart).getTime() - new Date(firstCapture).getTime()) / 1000;
        startSeconds = sliceOffsetSeconds({ explicitOffset: base + delta });
      } else {
        startSeconds = sliceOffsetSeconds({ videoStartedAt: firstCapture, captureStart: window.captureStart });
      }
      const clipName = `${randomUUID()}.mp4`;
      const command = buildSliceCommand({
        input: safeJoin(config.uploadDir, raw.stored_name),
        output: safeJoin(config.clipsDir, clipName),
        startSeconds,
      });
      await runFfmpeg(command);
      await query(
        "INSERT INTO footage (id, batch_id, booking_id, kind, original_name, stored_name, mime_type, size_bytes, clip_stored_name) VALUES ($1,$2,$3,'clip',$4,$5,'video/mp4',$6,$7)",
        [randomUUID(), sliceRoute[1], item.booking_id, `${item.order_ref}-17s.mp4`, raw.stored_name, fs.statSync(safeJoin(config.clipsDir, clipName)).size, clipName],
      );
      await query("UPDATE bookings SET status = CASE WHEN status IN ('batched','scheduled','filmed') THEN 'filmed' ELSE status END, updated_at = now() WHERE id = $1", [item.booking_id]);
    }
    return redirect(res, `/admin/batches/${sliceRoute[1]}`, 303);
  }

  const adminCreativeFile = pathname.match(/^\/admin\/files\/creative\/([0-9a-f-]+)$/);
  if (adminCreativeFile && req.method === "GET") {
    const file = (await query("SELECT * FROM creatives WHERE id = $1", [adminCreativeFile[1]])).rows[0];
    if (!file) return send(res, 404, "Not found");
    return sendFile(res, safeJoin(config.uploadDir, file.stored_name), {
      mime: file.mime_type,
      downloadName: url.searchParams.get("download") ? file.original_name : undefined,
    }) || send(res, 404, "Not found");
  }

  const adminFootageFile = pathname.match(/^\/admin\/files\/footage\/([0-9a-f-]+)$/);
  if (adminFootageFile && req.method === "GET") {
    const file = (await query("SELECT * FROM footage WHERE id = $1", [adminFootageFile[1]])).rows[0];
    if (!file) return send(res, 404, "Not found");
    return sendFile(res, footagePath(file), { mime: file.clip_stored_name ? "video/mp4" : file.mime_type }) || send(res, 404, "Not found");
  }

  const verifyFootage = pathname.match(/^\/admin\/footage\/([0-9a-f-]+)\/verify$/);
  if (verifyFootage && req.method === "POST") {
    const clip = (await query("UPDATE footage SET verified = TRUE WHERE id = $1 RETURNING *", [verifyFootage[1]])).rows[0];
    if (clip?.booking_id) await query("UPDATE bookings SET status = 'verified', updated_at = now() WHERE id = $1", [clip.booking_id]);
    return redirect(res, clip?.booking_id ? `/admin/orders/${clip.booking_id}` : "/admin", 303);
  }

  const releaseFootage = pathname.match(/^\/admin\/footage\/([0-9a-f-]+)\/release$/);
  if (releaseFootage && req.method === "POST") {
    const { fields } = await readForm(req);
    const clip = (await query("UPDATE footage SET verified = TRUE, released = TRUE WHERE id = $1 RETURNING *", [releaseFootage[1]])).rows[0];
    if (!clip?.booking_id) return html(res, 400, "Clip is not attached to an order");
    const booking = (await query("UPDATE bookings SET clip_released = TRUE, status = 'delivered', updated_at = now() WHERE id = $1 RETURNING *", [clip.booking_id])).rows[0];
    if (fields.email === "1") await sendDeliveryEmail(booking);
    return redirect(res, `/admin/orders/${booking.id}`, 303);
  }

  const freelancer = pathname.match(/^\/freelancer\/([a-f0-9]+)$/);
  if (freelancer && req.method === "GET") {
    const batch = (await query("SELECT * FROM batches WHERE freelancer_token = $1", [freelancer[1]])).rows[0];
    if (!batch) return html(res, 404, "Brief not found");
    return html(res, 200, freelancerPage({ batch, items: await batchItems(batch.id) }));
  }
  const freelancerUpload = pathname.match(/^\/freelancer\/([a-f0-9]+)\/upload$/);
  if (freelancerUpload && req.method === "POST") {
    const batch = (await query("SELECT * FROM batches WHERE freelancer_token = $1", [freelancerUpload[1]])).rows[0];
    if (!batch) return html(res, 404, "Brief not found");
    const { fields, files } = await readForm(req);
    const file = files.find((item) => item.field === "footage") || files[0];
    if (!file) return html(res, 400, "Footage file required");
    const saved = saveFootage(file);
    const kind = fields.kind === "clip" ? "clip" : "raw";
    await query(
      "INSERT INTO footage (id, batch_id, booking_id, kind, original_name, stored_name, mime_type, size_bytes, clip_stored_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [randomUUID(), batch.id, fields.booking_id || null, kind, saved.originalName, saved.storedName, saved.mimeType, saved.sizeBytes, kind === "clip" ? saved.storedName : null],
    );
    if (fields.booking_id) {
      await query("UPDATE bookings SET status = CASE WHEN status IN ('batched','scheduled','paid') THEN 'filmed' ELSE status END, updated_at = now() WHERE id = $1", [fields.booking_id]);
    }
    return redirect(res, `/freelancer/${batch.freelancer_token}`, 303);
  }

  if (req.method === "GET") {
    const staticName = pathname.replace(/^\//, "");
    if (staticName && !staticName.includes("..") && serveStatic(res, safeJoin(config.publicDir, staticName))) return;
  }

  if (req.method === "GET") {
    return html(res, 404, publicPage("Page not found | The Pop Moment", legalBody("/not-found"), "/"));
  }
  return json(res, 404, { error: "Not found" });
}

export async function startServer() {
  ensureDirs();
  if (config.databaseUrl) await migrate();
  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      if (!error.status || error.status >= 500) console.error(error);
      if (!res.headersSent) json(res, error.status || 500, { error: error.status ? error.message : "Server error" });
    });
  });
  await new Promise((resolve) => server.listen(config.port, config.host, resolve));
  console.log(`The Pop Moment listening on http://${config.host}:${config.port}`);
  return server;
}

const isDirect = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isDirect) {
  startServer().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
