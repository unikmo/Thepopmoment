import { ORDER_STATUSES, PAYMENT_STATUSES, PRINT_STATUSES } from "./config.mjs";
import { escapeHtml, formatWhen, label, layout, money, publicChrome } from "./html.mjs";
import { cutList } from "./ffmpeg.mjs";
import { toNyLocalInput } from "./time.mjs";

function options(values, selected) {
  return values.map((value) => `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label(value))}</option>`).join("");
}

export function orderPage({ booking, creatives, clips, created }) {
  const creativeList = creatives.length
    ? creatives.map((file) => `<li><a href="/order/${booking.public_token}/creative/${file.id}">${escapeHtml(file.original_name)}</a> · ${escapeHtml(file.mime_type)}</li>`).join("")
    : "<li>No creative uploaded yet.</li>";
  const clipList = clips.length
    ? clips.map((clip) => `<article class="card"><p class="ok">Verified proof clip</p><video class="preview" controls src="/order/${booking.public_token}/clips/${clip.id}"></video><p><a class="btn" href="/order/${booking.public_token}/clips/${clip.id}?download=1">Download clip</a></p></article>`).join("")
    : `<p class="muted">${booking.status === "delivered" ? "Proof is being prepared for download." : "Your verified 17-second proof clip will appear here after filming and review."}</p>`;
  const vip = booking.package === "vip"
    ? `<div class="card"><h2>VIP cards</h2><p>Print status: <strong>${escapeHtml(label(booking.print_status))}</strong></p><p>Tracking: ${escapeHtml(booking.tracking_number || "Not shipped yet")}</p></div>`
    : "";
  return layout({
    title: `${booking.order_ref} · The Pop Moment`,
    body: publicChrome(`<main class="wrap" style="padding:36px 0 60px">
      ${created ? `<div class="alert"><strong>Booking received.</strong> Your order reference is ${escapeHtml(booking.order_ref)}. Keep this private link to track status, upload creative and download proof.</div>` : ""}
      <p class="muted">Private order link</p>
      <h1>${escapeHtml(booking.order_ref)}</h1>
      <p>${escapeHtml(booking.company)} · ${escapeHtml(booking.package === "vip" ? "VIP Launch" : "Spotlight")} · ${escapeHtml(label(booking.daypart))}</p>
      <div class="grid">
        <div class="card"><h2>Status</h2><p class="pill">${escapeHtml(label(booking.status))}</p><p>Payment: ${escapeHtml(label(booking.payment_status))}</p><p>Estimated total: ${money(booking.estimated_total_cents)}</p>${booking.payment_link ? `<p><a href="${escapeHtml(booking.payment_link)}">Payment link</a></p>` : ""}</div>
        <div class="card"><h2>Occasion</h2><p>${escapeHtml(booking.occasion)}</p><p class="muted">Submitted ${escapeHtml(formatWhen(booking.created_at))}</p></div>
      </div>
      <div class="card"><h2>Creative</h2><ul>${creativeList}</ul>
        <form method="post" action="/order/${booking.public_token}/creative" enctype="multipart/form-data">
          <label>Upload or replace creative<input type="file" name="creative" accept=".mp4,.png,.jpg,.jpeg" required></label>
          <button class="btn" type="submit">Upload creative</button>
        </form>
      </div>
      ${vip}
      <div class="card"><h2>Proof delivery</h2>${clipList}</div>
    </main>`),
  });
}

export function adminLoginPage({ error, configured }) {
  return layout({
    title: "Admin login · The Pop Moment",
    body: `<main class="wrap" style="max-width:460px;padding:80px 0">
      <p class="muted">OPERATIONS</p>
      <h1>Admin dashboard</h1>
      <p>Spotlight and VIP orders, Blindspot batches, freelancer briefs and proof release.</p>
      ${configured ? "" : `<div class="alert">Set <code>ADMIN_DASHBOARD_PASSWORD</code> and <code>ADMIN_SESSION_SECRET</code> on this Host Europe server before admin access can be used.</div>`}
      ${error ? `<div class="alert">Incorrect password.</div>` : ""}
      <form method="post" action="/admin/login">
        <label>Password<input name="password" type="password" autocomplete="current-password" required ${configured ? "" : "disabled"}></label>
        <button class="btn" type="submit" ${configured ? "" : "disabled"}>Open dashboard</button>
      </form>
    </main>`,
  });
}

function adminShell(title, inner) {
  return layout({
    title,
    body: `<header class="top"><div class="wrap nav"><a class="wordmark" href="/admin">THE <i>POP</i> MOMENT · ADMIN</a><nav class="row"><a href="/admin">Orders</a><a href="/admin/batches">Batches</a><form method="post" action="/admin/logout"><button class="btn secondary" type="submit">Sign out</button></form></nav></div></header><main class="wrap" style="padding:28px 0 70px">${inner}</main>`,
  });
}

export function adminOrdersPage({ orders, filters, metrics }) {
  const rows = orders.map((order) => `<tr>
    <td><a href="/admin/orders/${order.id}"><strong>${escapeHtml(order.order_ref)}</strong></a><div class="muted">${escapeHtml(order.company)}</div></td>
    <td>${escapeHtml(order.package)}</td>
    <td>${escapeHtml(order.daypart)}</td>
    <td><span class="pill">${escapeHtml(label(order.status))}</span></td>
    <td>${escapeHtml(label(order.payment_status))}</td>
    <td>${money(order.estimated_total_cents)}</td>
  </tr>`).join("") || `<tr><td colspan="6">No orders match these filters.</td></tr>`;
  return adminShell("Orders · Admin", `
    <h1>Orders</h1>
    <div class="grid">
      <div class="card"><div class="muted">Open enquiries</div><strong>${metrics.enquiries}</strong></div>
      <div class="card"><div class="muted">Ready to batch</div><strong>${metrics.ready}</strong></div>
    </div>
    <form class="card grid" method="get" action="/admin">
      <label>Status<select name="status"><option value="">All</option>${options(ORDER_STATUSES, filters.status)}</select></label>
      <label>Package<select name="package"><option value="">All</option>${options(["spotlight", "vip"], filters.package)}</select></label>
      <label>Day / night<select name="daypart"><option value="">All</option>${options(["daytime", "nighttime", "both"], filters.daypart)}</select></label>
      <label>Payment<select name="payment"><option value="">All</option>${options(PAYMENT_STATUSES, filters.payment)}</select></label>
      <div class="row"><button class="btn" type="submit">Filter</button><a href="/admin">Clear</a></div>
    </form>
    <div class="card"><table><thead><tr><th>Order</th><th>Package</th><th>Daypart</th><th>Status</th><th>Payment</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table></div>
  `);
}

export function adminOrderPage({ booking, creatives, footage, batches }) {
  const creativeHtml = creatives.map((file) => {
    const preview = file.mime_type.startsWith("image/")
      ? `<img class="preview" src="/admin/files/creative/${file.id}" alt="">`
      : `<video class="preview" controls src="/admin/files/creative/${file.id}"></video>`;
    return `<div>${preview}<p><a href="/admin/files/creative/${file.id}?download=1">${escapeHtml(file.original_name)}</a></p></div>`;
  }).join("") || "<p class='muted'>No creative uploaded.</p>";
  const footageHtml = footage.map((item) => `<div class="card"><p>${escapeHtml(item.kind)} · ${escapeHtml(item.original_name)} · ${item.released ? "released" : item.verified ? "verified" : "awaiting review"}</p>${item.clip_stored_name || item.kind === "clip" ? `<video class="preview" controls src="/admin/files/footage/${item.id}"></video>` : ""}<div class="row">
      <form method="post" action="/admin/footage/${item.id}/verify"><button class="btn secondary" type="submit">Mark verified</button></form>
      <form method="post" action="/admin/footage/${item.id}/release"><input type="hidden" name="email" value="1"><button class="btn" type="submit">Verify &amp; Release to Client</button></form>
    </div></div>`).join("") || "<p class='muted'>No proof clips yet.</p>";
  const batchLinks = batches.map((batch) => `<li><a href="/admin/batches/${batch.id}">${escapeHtml(batch.name)}</a> · ${escapeHtml(batch.daypart)} · ${escapeHtml(String(batch.shoot_date).slice(0, 10))}</li>`).join("") || "<li>Not batched yet.</li>";
  return adminShell(`${booking.order_ref} · Admin`, `
    <p><a href="/admin">← Orders</a></p>
    <h1>${escapeHtml(booking.order_ref)}</h1>
    <p>${escapeHtml(booking.company)} · <a href="mailto:${escapeHtml(booking.email)}">${escapeHtml(booking.email)}</a></p>
    <p>Private client link: <a href="/order/${booking.public_token}">/order/${escapeHtml(booking.public_token)}</a></p>
    <div class="grid">
      <form class="card" method="post" action="/admin/orders/${booking.id}">
        <h2>Status &amp; payment</h2>
        <label>Status<select name="status">${options(ORDER_STATUSES, booking.status)}</select></label>
        <label>Payment<select name="payment_status">${options(PAYMENT_STATUSES, booking.payment_status)}</select></label>
        <label>Payment link<input name="payment_link" value="${escapeHtml(booking.payment_link || "")}"></label>
        <label>Payment reference<input name="payment_reference" value="${escapeHtml(booking.payment_reference || "")}"></label>
        <label>Operator notes<textarea name="operator_notes" rows="5">${escapeHtml(booking.operator_notes || "")}</textarea></label>
        ${booking.package === "vip" ? `
          <label>Print status<select name="print_status">${options(PRINT_STATUSES, booking.print_status)}</select></label>
          <label>Shipping name<input name="shipping_name" value="${escapeHtml(booking.shipping_name || "")}"></label>
          <label>Shipping address<textarea name="shipping_address" rows="3">${escapeHtml(booking.shipping_address || "")}</textarea></label>
          <label>City<input name="shipping_city" value="${escapeHtml(booking.shipping_city || "")}"></label>
          <label>Postal code<input name="shipping_postal" value="${escapeHtml(booking.shipping_postal || "")}"></label>
          <label>Country<input name="shipping_country" value="${escapeHtml(booking.shipping_country || "")}"></label>
          <label>Tracking number<input name="tracking_number" value="${escapeHtml(booking.tracking_number || "")}"></label>
        ` : ""}
        <button class="btn" type="submit">Save order</button>
      </form>
      <div>
        <div class="card"><h2>Details</h2><p>${escapeHtml(booking.occasion)}</p><p>${escapeHtml(booking.package)} · ${escapeHtml(booking.daypart)} · rush ${booking.rush ? "yes" : "no"} · creative prep ${booking.creative_prep_count}</p><p>Estimated ${money(booking.estimated_total_cents)}</p></div>
        <div class="card"><h2>Batches</h2><ul>${batchLinks}</ul></div>
      </div>
    </div>
    <div class="card"><h2>Creative</h2>${creativeHtml}</div>
    <div class="card"><h2>Proof review</h2>${footageHtml}</div>
  `);
}

export function adminBatchesPage({ batches, eligible }) {
  const rows = batches.map((batch) => `<tr>
    <td><a href="/admin/batches/${batch.id}"><strong>${escapeHtml(batch.name)}</strong></a></td>
    <td>${escapeHtml(batch.daypart)}</td>
    <td>${escapeHtml(String(batch.shoot_date).slice(0, 10))}</td>
    <td>${escapeHtml(batch.screen_name)}</td>
    <td>${escapeHtml(batch.screen_city || "—")}</td>
    <td>${batch.item_count}</td>
  </tr>`).join("") || `<tr><td colspan="6">No batches yet.</td></tr>`;
  const eligibleRows = eligible.map((order) => `<tr><td>${escapeHtml(order.order_ref)}</td><td>${escapeHtml(order.company)}</td><td>${escapeHtml(order.package)}</td><td>${escapeHtml(order.daypart)}</td><td>${escapeHtml(label(order.status))}</td></tr>`).join("") || `<tr><td colspan="5">No approved or paid orders waiting.</td></tr>`;
  return adminShell("Batches · Admin", `
    <h1>Shoot batches</h1>
    <form class="card grid" method="post" action="/admin/batches">
      <label>Batch name<input name="name" required placeholder="Times Square daytime 12 Jan"></label>
      <label>Day / night<select name="daypart"><option value="daytime">Daytime</option><option value="nighttime">Nighttime</option></select></label>
      <label>Shoot date<input type="date" name="shoot_date" required></label>
      <label>Blindspot screen<input name="screen_name" required placeholder="Screen name"></label>
      <label>City / location<input name="screen_city" placeholder="Times Square, New York"></label>
      <label>Screen location notes<input name="screen_location" placeholder="Broadway & 46th"></label>
      <label class="span-all">Vantage point<input name="vantage_point" placeholder="Street-level opposite the screen"></label>
      <div><button class="btn" type="submit">Create batch</button></div>
    </form>
    <div class="card"><table><thead><tr><th>Batch</th><th>Daypart</th><th>Date</th><th>Screen</th><th>City</th><th>Ads</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="card"><h2>Approved / paid orders</h2><table><thead><tr><th>Order</th><th>Company</th><th>Package</th><th>Daypart</th><th>Status</th></tr></thead><tbody>${eligibleRows}</tbody></table></div>
  `);
}

export function adminBatchPage({ batch, items, eligible, footage }) {
  const cuts = cutList(items);
  const itemRows = items.map((item, index) => {
    const cut = cuts[index];
    return `<tr>
      <td>${item.play_order}</td>
      <td><a href="/admin/orders/${item.booking_id}">${escapeHtml(item.order_ref)}</a><div class="muted">${escapeHtml(item.company)}</div></td>
      <td>${escapeHtml(formatWhen(item.scheduled_play_at))}</td>
      <td>${escapeHtml(formatWhen(cut.captureStart))} → ${escapeHtml(formatWhen(cut.captureEnd))}<div class="muted">17 seconds · 1s before + 15s ad + 1s after</div></td>
      <td>
        <form method="post" action="/admin/batches/${batch.id}/items/${item.id}">
          <input type="number" name="play_order" min="1" value="${item.play_order}" style="width:70px">
          <input type="datetime-local" name="scheduled_play_at" value="${escapeHtml(toNyLocalInput(item.scheduled_play_at))}">
          <button class="btn secondary" type="submit">Update</button>
        </form>
      </td>
    </tr>`;
  }).join("") || `<tr><td colspan="5">No ads in this batch yet.</td></tr>`;
  const addOptions = eligible.map((order) => `<option value="${order.id}">${escapeHtml(order.order_ref)} · ${escapeHtml(order.company)} · ${escapeHtml(order.package)}</option>`).join("");
  const footageHtml = footage.map((item) => `<div class="card"><p>${escapeHtml(item.kind)} · ${escapeHtml(item.original_name)}</p>${item.kind === "raw" || item.clip_stored_name || item.kind === "clip" ? `<video class="preview" controls src="/admin/files/footage/${item.id}"></video>` : ""}
    ${item.kind === "clip" ? `<form method="post" action="/admin/footage/${item.id}/release"><button class="btn" type="submit">Verify &amp; Release to Client</button></form>` : ""}
  </div>`).join("") || "<p class='muted'>No freelancer footage uploaded yet.</p>";
  const sliceTargets = items.map((item) => `<option value="${item.booking_id}">${item.play_order}. ${escapeHtml(item.order_ref)}</option>`).join("");
  return adminShell(`${batch.name} · Batch`, `
    <p><a href="/admin/batches">← Batches</a></p>
    <h1>${escapeHtml(batch.name)}</h1>
    <p>${escapeHtml(batch.daypart)} · ${escapeHtml(String(batch.shoot_date).slice(0, 10))} · ${escapeHtml(batch.screen_name)} · ${escapeHtml(batch.screen_city || "")}</p>
    <p>Freelancer brief: <a href="/freelancer/${batch.freelancer_token}">/freelancer/${escapeHtml(batch.freelancer_token)}</a></p>
    <div class="row">
      <a class="btn" href="/admin/batches/${batch.id}/playlist.csv">Download CSV playlist</a>
      <a class="btn secondary" href="/admin/batches/${batch.id}/playlist.json">Download JSON playlist</a>
      <a class="btn secondary" href="/admin/batches/${batch.id}/creatives.zip">Download ordered creatives</a>
    </div>
    <form class="card grid" method="post" action="/admin/batches/${batch.id}">
      <label>Blindspot campaign reference<input name="blindspot_campaign_ref" value="${escapeHtml(batch.blindspot_campaign_ref || "")}"></label>
      <label>Proof-of-play notes<textarea name="proof_of_play_notes" rows="3">${escapeHtml(batch.proof_of_play_notes || "")}</textarea></label>
      <label>Freelancer name<input name="freelancer_name" value="${escapeHtml(batch.freelancer_name || "")}"></label>
      <label>Freelancer email<input name="freelancer_email" value="${escapeHtml(batch.freelancer_email || "")}"></label>
      <label>Freelancer phone<input name="freelancer_phone" value="${escapeHtml(batch.freelancer_phone || "")}"></label>
      <label>Shoot window start (New York)<input type="datetime-local" name="shoot_window_start" value="${escapeHtml(toNyLocalInput(batch.shoot_window_start))}"></label>
      <label>Shoot window end (New York)<input type="datetime-local" name="shoot_window_end" value="${escapeHtml(toNyLocalInput(batch.shoot_window_end))}"></label>
      <label>Vantage instructions<textarea name="vantage_instructions" rows="3">${escapeHtml(batch.vantage_instructions || batch.vantage_point || "")}</textarea></label>
      <label>Freelancer notes<textarea name="freelancer_notes" rows="3">${escapeHtml(batch.freelancer_notes || "")}</textarea></label>
      <div><button class="btn" type="submit">Save batch</button></div>
    </form>
    <form class="card row" method="post" action="/admin/batches/${batch.id}/items">
      <label>Add order<select name="booking_id" required>${addOptions || "<option value=''>No eligible orders</option>"}</select></label>
      <label>Play order<input type="number" name="play_order" min="1" value="${items.length + 1}"></label>
      <label>Scheduled play time (New York)<input type="datetime-local" name="scheduled_play_at" required></label>
      <button class="btn" type="submit">Add 15-second ad</button>
    </form>
    <div class="card"><h2>Playlist and 17-second capture windows</h2><table><thead><tr><th>#</th><th>Order</th><th>Play start</th><th>Capture window</th><th>Adjust</th></tr></thead><tbody>${itemRows}</tbody></table></div>
    <form class="card" method="post" action="/admin/batches/${batch.id}/footage" enctype="multipart/form-data">
      <h2>Upload footage</h2>
      <label>File<input type="file" name="footage" accept="video/mp4,video/quicktime,video/webm" required></label>
      <label>Type<select name="kind"><option value="raw">Continuous raw shoot</option><option value="clip">Pre-cut 17-second clip</option></select></label>
      <label>Attach clip to order<select name="booking_id"><option value="">Batch raw / unassigned</option>${sliceTargets}</select></label>
      <button class="btn" type="submit">Upload</button>
    </form>
    <form class="card grid" method="post" action="/admin/batches/${batch.id}/slice">
      <h2>Slice 17-second clips from raw video</h2>
      <label>Raw footage<select name="footage_id">${footage.filter((item) => item.kind === "raw").map((item) => `<option value="${item.id}">${escapeHtml(item.original_name)}</option>`).join("")}</select></label>
      <label>Video start offset (seconds)<input name="video_offset" type="number" step="0.001" min="0" placeholder="0"></label>
      <label>Or slice one order in-point (seconds)<input name="in_point" type="number" step="0.001" min="0"></label>
      <label>Order for single slice<select name="booking_id"><option value="">Slice every ad from offset</option>${sliceTargets}</select></label>
      <div><button class="btn" type="submit">Slice with ffmpeg</button></div>
    </form>
    <div class="card"><h2>Uploaded footage</h2>${footageHtml}</div>
  `);
}

export function freelancerPage({ batch, items }) {
  const cuts = cutList(items);
  const rows = items.map((item, index) => {
    const cut = cuts[index];
    return `<tr><td>${item.play_order}</td><td>${escapeHtml(item.company)}</td><td>${escapeHtml(formatWhen(item.scheduled_play_at))}</td><td>${escapeHtml(formatWhen(cut.captureStart))} – ${escapeHtml(formatWhen(cut.captureEnd))}</td></tr>`;
  }).join("") || `<tr><td colspan="4">The playlist is not scheduled yet.</td></tr>`;
  const clipForms = items.map((item) => `<form class="card" method="post" action="/freelancer/${batch.freelancer_token}/upload" enctype="multipart/form-data">
    <input type="hidden" name="kind" value="clip">
    <input type="hidden" name="booking_id" value="${item.booking_id}">
    <label>17-second clip for play ${item.play_order} · ${escapeHtml(item.company)}<input type="file" name="footage" accept="video/mp4,video/quicktime,video/webm" required></label>
    <button class="btn" type="submit">Upload clip</button>
  </form>`).join("");
  return layout({
    title: `Shoot brief · ${batch.name}`,
    body: publicChrome(`<main class="wrap" style="padding:36px 0 70px">
      <p class="muted">Freelancer shoot brief</p>
      <h1>${escapeHtml(batch.name)}</h1>
      <div class="card">
        <p><strong>Screen:</strong> ${escapeHtml(batch.screen_name)} · ${escapeHtml(batch.screen_city || "")} · ${escapeHtml(batch.screen_location || "")}</p>
        <p><strong>Shoot date:</strong> ${escapeHtml(String(batch.shoot_date).slice(0, 10))} · ${escapeHtml(batch.daypart)}</p>
        <p><strong>Window:</strong> ${escapeHtml(formatWhen(batch.shoot_window_start))} – ${escapeHtml(formatWhen(batch.shoot_window_end))} · New York time</p>
        <p><strong>Vantage point:</strong> ${escapeHtml(batch.vantage_instructions || batch.vantage_point || "Follow the operator notes.")}</p>
        <p>${escapeHtml(batch.freelancer_notes || "")}</p>
      </div>
      <div class="alert"><strong>Capture spec:</strong> Catch 1 second before and 1 second after each 15-second ad. Deliver a 17-second clip per ad.</div>
      <div class="card"><h2>Ordered playlist</h2><table><thead><tr><th>#</th><th>Client</th><th>Play start</th><th>17s capture window</th></tr></thead><tbody>${rows}</tbody></table></div>
      <form class="card" method="post" action="/freelancer/${batch.freelancer_token}/upload" enctype="multipart/form-data">
        <h2>Upload continuous raw shoot</h2>
        <input type="hidden" name="kind" value="raw">
        <label>Raw video<input type="file" name="footage" accept="video/mp4,video/quicktime,video/webm" required></label>
        <button class="btn" type="submit">Upload raw footage</button>
      </form>
      <h2>Or upload individual 17-second clips</h2>
      ${clipForms}
    </main>`, { bookingCta: false }),
  });
}

