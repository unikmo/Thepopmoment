export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function money(cents) {
  return `$${(Number(cents || 0) / 100).toLocaleString("en-US")}`;
}

export function label(value) {
  return String(value || "—").replaceAll("_", " ");
}

export { formatNy as formatWhen } from "./time.mjs";

export const sharedCss = `
:root{--ink:#16232c;--muted:#56616a;--teal:#155b5d;--warm:#f7f5f0;--line:#dbded9;--gold:#ae783d}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.55 Arial,sans-serif}
a{color:inherit} .wrap{width:min(1100px,calc(100% - 40px));margin:auto}
.top{border-bottom:1px solid var(--line);background:#fff}.nav{min-height:72px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.wordmark{font-weight:800;letter-spacing:.12em;text-decoration:none}.wordmark i{font-style:normal;color:var(--teal)}
.btn,button.btn{display:inline-flex;align-items:center;justify-content:center;background:var(--teal);color:#fff;padding:12px 18px;border-radius:3px;font-weight:700;border:1px solid var(--teal);text-decoration:none;cursor:pointer}
.btn.secondary{background:transparent;color:var(--ink);border-color:#b4b9b5}
.card{border:1px solid var(--line);border-radius:3px;padding:22px;background:#fff;margin:16px 0}
.muted{color:var(--muted)} .ok{color:var(--teal);font-weight:700} .alert{padding:12px 14px;border:1px solid #d7b48a;background:#fff8ee;margin:12px 0}
label{display:grid;gap:6px;font-weight:600;font-size:14px;margin:10px 0}
input,select,textarea{width:100%;font:inherit;padding:11px;border:1px solid #b4b9b5;border-radius:3px}
table{width:100%;border-collapse:collapse} th,td{border-top:1px solid var(--line);padding:10px 8px;text-align:left;font-size:14px;vertical-align:top}
th{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.06em}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px} .row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.pill{display:inline-flex;padding:4px 8px;border:1px solid var(--line);border-radius:999px;font-size:12px;text-transform:uppercase}
video,img.preview{max-width:100%;background:#111} footer{padding:24px 0;border-top:1px solid var(--line);color:var(--muted);font-size:13px}
@media(max-width:800px){.grid{grid-template-columns:1fr}}
`;

export function layout({ title, body, extraHead = "" }) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><link rel="icon" href="/favicon.ico"><style>${sharedCss}</style>${extraHead}</head><body>${body}</body></html>`;
}

export function publicChrome(inner, { bookingCta = true } = {}) {
  const cta = bookingCta ? `<a class="btn" href="/#enquire">Request booking</a>` : `<span class="muted">Operations</span>`;
  return `<header class="top"><div class="wrap nav"><a class="wordmark" href="/">THE <i>POP</i> MOMENT</a>${cta}</div></header>${inner}<footer><div class="wrap">© The Pop Moment · PlanetHike OÜ · <a href="/imprint/">Imprint</a> · <a href="/privacy/">Privacy</a> · <a href="/terms/">Terms</a></div></footer>`;
}
