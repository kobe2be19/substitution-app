// Shared helpers for The Substitution Tribune (native on substitution.app/tribune).
// Supabase (database + email sign-in), Stripe (membership), Resend (newsletter).
// No npm dependencies: every service is called over HTTPS with fetch.
import crypto from "node:crypto";
import { env, SITE_URL, json } from "./shared.mjs";

export { env, SITE_URL, json };

// ---------- small utils ----------
export const lower = (s) => String(s || "").trim().toLowerCase();
export const sha256 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");
export const token = (bytes = 24) => crypto.randomBytes(bytes).toString("hex");
export function safeEqual(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}
export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export const isEmail = (s) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(String(s || ""));
export function slugify(s) {
  return String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || `piece-${Date.now()}`;
}

// Article HTML comes from our own pipeline and is approved by an editor, but it is
// still cleaned: no scripts, frames, forms, inline handlers or javascript: links.
export function cleanHtml(html) {
  return String(html || "")
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta|base)\b[\s\S]*?(<\/\s*\1\s*>|\/?>)/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*("|')\s*(javascript|vbscript|data):[^"']*\2/gi, '$1="#"');
}

// ---------- Supabase (PostgREST with the service role key) ----------
const sbUrl = () => env("SUPABASE_URL", "").replace(/\/$/, "");

export async function db(path, { method = "GET", body, prefer } = {}) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(`${sbUrl()}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys only go in apikey.
      ...(key.startsWith("eyJ") ? { Authorization: `Bearer ${key}` } : {}),
      "Content-Type": "application/json",
      ...(prefer ? { Prefer: prefer } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`Supabase ${method} ${path} -> ${res.status}: ${text.slice(0, 300)}`);
  return data;
}

// Who is signed in? Verifies the Supabase access token and returns the email, or null.
export async function signedInEmail(req) {
  const auth = req.headers.get("authorization") || "";
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const res = await fetch(`${sbUrl()}/auth/v1/user`, {
    headers: { apikey: env("SUPABASE_ANON_KEY"), Authorization: `Bearer ${m[1]}` },
  });
  if (!res.ok) return null;
  const user = await res.json();
  return user?.email && user?.email_confirmed_at !== null ? lower(user.email) : null;
}

const ACTIVE = new Set(["active", "trialing", "past_due"]);
export async function membership(email) {
  if (!email) return { member: false };
  const rows = await db(`tribune_members?email=eq.${encodeURIComponent(email)}&select=*`);
  const m = rows?.[0];
  const notExpired = !m?.current_period_end || new Date(m.current_period_end) > new Date(Date.now() - 3 * 864e5);
  return { member: !!m && ACTIVE.has(m.status) && notExpired, row: m || null };
}

// ---------- articles ----------
const PUBLIC_FIELDS = "id,slug,series,title,dek,author,cover_url,cover_credit,preview_html,is_free,sources,published_at";

export async function publishedList(limit = 30) {
  return db(`tribune_articles?status=eq.published&select=${PUBLIC_FIELDS}&order=published_at.desc&limit=${limit}`);
}
export async function articleBySlug(slug, { withBody = false } = {}) {
  const fields = withBody ? `${PUBLIC_FIELDS},body_html` : PUBLIC_FIELDS;
  const rows = await db(`tribune_articles?slug=eq.${encodeURIComponent(slug)}&status=eq.published&select=${fields}`);
  return rows?.[0] || null;
}
export const articleUrl = (a) => `${SITE_URL()}/tribune/${a.slug}`;

// ---------- email (Resend) ----------
export const FROM = () => env("TRIBUNE_FROM", "The Substitution Tribune <tribune@substitution.app>");
export const EDITOR = () => env("TRIBUNE_EDITOR_EMAIL", "info@substitution.app");

export async function sendEmail(msg) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM(), ...msg }),
  });
  if (!res.ok) throw new Error(`Resend -> ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}
export async function sendBatch(messages) {
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100).map((m) => ({ from: FROM(), ...m }));
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify(chunk),
    });
    if (!res.ok) throw new Error(`Resend batch -> ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

// ---------- publishing ----------
// Publishes an approved article and sends the newsletter once.
// Members get the whole piece; free readers get the preview and a subscribe link.
export async function publishAndSend(article) {
  const now = new Date().toISOString();
  const [a] = await db(`tribune_articles?id=eq.${article.id}`, {
    method: "PATCH", prefer: "return=representation",
    body: { status: "published", published_at: article.published_at || now, updated_at: now },
  });
  if (a.newsletter_sent_at || env("TRIBUNE_SEND_NEWSLETTER", "true") === "false") return a;

  const subs = await db("tribune_subscribers?status=eq.active&select=email,unsubscribe_token");
  const members = new Set((await db("tribune_members?select=email,status")).filter((m) => ACTIVE.has(m.status)).map((m) => m.email));
  const url = articleUrl(a);
  const messages = subs.map((s) => {
    const full = a.is_free || members.has(s.email);
    const unsub = `${SITE_URL()}/api/tribune/unsubscribe?e=${encodeURIComponent(s.email)}&t=${s.unsubscribe_token}`;
    return {
      to: [s.email],
      subject: a.title,
      html: emailHtml(a, { full, url, unsub }),
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    };
  });
  if (messages.length) await sendBatch(messages);
  await db(`tribune_articles?id=eq.${a.id}`, { method: "PATCH", body: { newsletter_sent_at: new Date().toISOString() } });
  return a;
}

// ---------- HTML ----------
const FONT = "https://substitution.app/assets/fonts";
export const CSS = `
@font-face{font-family:Inter;font-weight:400;font-display:swap;src:url(${FONT}/inter-latin-400-normal.woff2) format("woff2")}
@font-face{font-family:Inter;font-weight:600;font-display:swap;src:url(${FONT}/inter-latin-600-normal.woff2) format("woff2")}
:root{--ink:#0b0b0b;--mute:#6b6b6b;--rule:#e6e6e6;--serif:Georgia,'Times New Roman',serif;--sans:Inter,-apple-system,Arial,sans-serif}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:#fff;color:var(--ink);font:17px/1.65 var(--sans)}
a{color:inherit}
.mast{display:flex;align-items:center;justify-content:space-between;padding:18px 24px;border-bottom:1px solid var(--rule)}
.mast a{text-decoration:none}.word{font:700 22px var(--serif);letter-spacing:-.01em}
.mast nav a{font-size:14px;margin-left:18px;color:var(--mute)}
.wrap{max-width:720px;margin:0 auto;padding:40px 24px 80px}
.kick{font:600 12px var(--sans);letter-spacing:.14em;text-transform:uppercase;color:var(--mute)}
h1{font:700 clamp(32px,5vw,46px)/1.12 var(--serif);letter-spacing:-.015em;margin:10px 0 14px}
h2{font:700 26px/1.25 var(--serif);margin:36px 0 10px}
.dek{font:400 20px/1.5 var(--serif);color:#333;margin:0 0 18px}
.meta{font-size:14px;color:var(--mute);margin-bottom:28px}
.cover{width:100%;border-radius:4px;display:block}.credit{font-size:12px;color:var(--mute);margin:6px 0 28px}
article p,article li{font-size:18px}article img{max-width:100%}
.wall{margin:40px 0;padding:28px;border:1px solid var(--ink);border-radius:6px;text-align:center}
.wall h3{font:700 24px var(--serif);margin:0 0 8px}
.btn{display:inline-block;background:var(--ink);color:#fff;border:0;border-radius:999px;padding:13px 22px;font:600 15px var(--sans);cursor:pointer;text-decoration:none;margin:6px}
.btn.alt{background:#fff;color:var(--ink);border:1px solid var(--ink)}
.list a.item{display:block;text-decoration:none;padding:22px 0;border-bottom:1px solid var(--rule)}
.list .t{font:700 24px/1.25 var(--serif);margin:4px 0}.list .d{color:#333}
input[type=email]{width:100%;max-width:360px;padding:12px 14px;border:1px solid var(--ink);border-radius:999px;font:16px var(--sans)}
.sources{font-size:14px;color:var(--mute);border-top:1px solid var(--rule);margin-top:40px;padding-top:16px}
.note{font-size:14px;color:var(--mute)}
footer{border-top:1px solid var(--rule);padding:24px;text-align:center;font-size:13px;color:var(--mute)}
`;

export function page({ title, description = "", body, ogImage, url, script = "", noindex = false }) {
  const t = esc(title), d = esc(description);
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t}</title><meta name="description" content="${d}">
${noindex ? '<meta name="robots" content="noindex">' : ""}
<link rel="icon" href="/favicon.ico?v=2" sizes="any"><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=2"><link rel="apple-touch-icon" href="/assets/apple-touch-icon.png?v=2"><link rel="canonical" href="${esc(url || SITE_URL() + "/tribune")}">
<meta property="og:site_name" content="The Substitution Tribune"><meta property="og:title" content="${t}">
<meta property="og:description" content="${d}"><meta property="og:url" content="${esc(url || "")}">
<meta property="og:type" content="article"><meta property="og:image" content="${esc(ogImage || SITE_URL() + "/assets/share.jpg")}">
<meta name="twitter:card" content="summary_large_image">
<link rel="alternate" type="application/rss+xml" title="The Substitution Tribune" href="/api/tribune/feed">
<style>${CSS}</style></head><body>
<header class="mast"><a class="word" href="/tribune">The Substitution Tribune</a>
<nav><a href="/">Substitution</a><a href="/tribune/account">Account</a></nav></header>
${body}
<footer>The Substitution Tribune · Bayardelle &amp; Co. LLC · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></footer>
${script}</body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60" } });
}

export const fmtDate = (d) => d ? new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" }) : "";

export function sourcesHtml(sources) {
  if (!Array.isArray(sources) || !sources.length) return "";
  return `<div class="sources"><strong>Sources</strong><ul>${sources.map((s) =>
    `<li>${s.url ? `<a href="${esc(s.url)}" rel="noopener">${esc(s.title || s.url)}</a>` : esc(s.title)}</li>`).join("")}</ul></div>`;
}

export function emailHtml(a, { full, url, unsub }) {
  const body = full ? cleanHtml(a.preview_html) + cleanHtml(a.body_html)
    : `${cleanHtml(a.preview_html)}<p style="margin:28px 0"><a href="${esc(url)}" style="background:#0b0b0b;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-family:Arial,sans-serif">Subscribe to read the full piece</a></p>`;
  return `<div style="max-width:620px;margin:0 auto;font:17px/1.6 Georgia,serif;color:#0b0b0b">
<p style="font:600 11px Arial,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#6b6b6b">${esc(a.series)}</p>
<h1 style="font:700 30px/1.15 Georgia,serif;margin:6px 0 10px"><a href="${esc(url)}" style="color:#0b0b0b;text-decoration:none">${esc(a.title)}</a></h1>
${a.dek ? `<p style="font-size:19px;color:#333">${esc(a.dek)}</p>` : ""}
${a.cover_url ? `<img src="${esc(a.cover_url)}" alt="" style="width:100%;border-radius:4px">` : ""}
${body}
<p style="font:12px Arial,sans-serif;color:#6b6b6b;border-top:1px solid #e6e6e6;padding-top:14px;margin-top:32px">
The Substitution Tribune · Bayardelle &amp; Co. LLC, 418 Broadway, Ste N, Albany, NY 12207 ·
<a href="${esc(unsub)}" style="color:#6b6b6b">Unsubscribe</a></p></div>`;
}
