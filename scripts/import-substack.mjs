#!/usr/bin/env node
// Import a Substack export into the native Tribune (Supabase). Run on a computer, not on Netlify.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/import-substack.mjs ./substack-export --dry-run
//   (then the same without --dry-run)
//   Add --members with STRIPE_SECRET_KEY and TRIBUNE_LEGACY_PRICES=price_a,price_b to copy
//   existing paid Substack subscribers (their Stripe subscriptions) into tribune_members.
//
// What it does:
//   • posts.csv + posts/<id>.html  -> tribune_articles, status "published", newsletter marked as
//     already sent (so the archive is NEVER emailed again), legacy_substack_url kept for redirects.
//   • email_list*.csv              -> tribune_subscribers (only rows that still receive email).
//   It never sends email and never touches billing.
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
const DRY = process.argv.includes("--dry-run");
const MEMBERS = process.argv.includes("--members");
if (!dir || !fs.existsSync(dir)) { console.error("Usage: node scripts/import-substack.mjs <export-folder> [--dry-run] [--members]"); process.exit(1); }

const SB = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const PUB = process.env.SUBSTACK_URL || "https://substitutionpro.substack.com";

function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.some((x) => x !== ""));
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}
const slugify = (s) => String(s).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const clean = (h) => String(h).replace(/<\s*(script|style|iframe|form)\b[\s\S]*?<\/\s*\1\s*>/gi, "").replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "");

// Substack marks the paywall; split there. Otherwise the first three paragraphs are the preview.
function split(html, paid) {
  const marker = html.search(/<div[^>]*class="[^"]*paywall[^"]*"/i);
  if (!paid) return { preview_html: html, body_html: "", is_free: true };
  if (marker > 0) return { preview_html: html.slice(0, marker), body_html: html.slice(marker), is_free: false };
  const parts = html.split(/(?<=<\/p>)/i);
  return { preview_html: parts.slice(0, 3).join(""), body_html: parts.slice(3).join(""), is_free: false };
}

async function db(p, body, prefer) {
  if (DRY) return [];
  const res = await fetch(`${SB}/rest/v1/${p}`, {
    method: "POST",
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", Prefer: prefer },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${p} -> ${res.status} ${await res.text()}`);
  return res.json().catch(() => []);
}

// ---- posts ----
const postsCsv = path.join(dir, "posts.csv");
const articles = [];
if (fs.existsSync(postsCsv)) {
  for (const p of parseCsv(fs.readFileSync(postsCsv, "utf8"))) {
    if (p.is_published !== "true" || (p.type && p.type !== "newsletter")) continue;
    const id = p.post_id;
    const file = ["", ".html"].map((x) => path.join(dir, "posts", `${id}${x}`)).find((f) => fs.existsSync(f))
      || fs.readdirSync(path.join(dir, "posts")).map((f) => path.join(dir, "posts", f)).find((f) => path.basename(f).startsWith(id));
    if (!file) { console.warn("no html for", id, p.title); continue; }
    const slug = id.includes(".") ? id.split(".").slice(1).join(".") : slugify(p.title);
    const parts = split(clean(fs.readFileSync(file, "utf8")), p.audience === "only_paid");
    const when = p.post_date || new Date().toISOString();
    articles.push({
      slug, title: p.title, dek: p.subtitle || null, series: "Analytics", ...parts,
      status: "published", published_at: when, newsletter_sent_at: when, // never re-send the archive
      submitted_by: "substack-import", legacy_substack_url: `${PUB}/p/${slug}`,
    });
  }
}
console.log(`posts: ${articles.length}`, articles.map((a) => `${a.slug}${a.is_free ? "" : " (paid)"}`));
if (articles.length) await db("tribune_articles?on_conflict=slug", articles, "resolution=ignore-duplicates");

// ---- newsletter list ----
const listFile = fs.readdirSync(dir).find((f) => /^email_list.*\.csv$/i.test(f));
let subs = [];
if (listFile) {
  subs = parseCsv(fs.readFileSync(path.join(dir, listFile), "utf8"))
    .filter((r) => r.email && r.email_disabled !== "true")
    .map((r) => ({ email: r.email.toLowerCase(), source: "substack-import", consent_at: r.created_at || new Date().toISOString() }));
}
console.log(`subscribers: ${subs.length}`);
for (let i = 0; i < subs.length; i += 500) await db("tribune_subscribers?on_conflict=email", subs.slice(i, i + 500), "resolution=ignore-duplicates");

// ---- paid members from Stripe (Substack billed them on your own Stripe account) ----
if (MEMBERS) {
  const prices = (process.env.TRIBUNE_LEGACY_PRICES || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!prices.length) throw new Error("Set TRIBUNE_LEGACY_PRICES to the Substack price IDs from Stripe.");
  const rows = [];
  for (const price of prices) {
    let after = null;
    do {
      const q = new URLSearchParams({ price, status: "all", limit: "100", "expand[]": "data.customer" });
      if (after) q.set("starting_after", after);
      const r = await fetch(`https://api.stripe.com/v1/subscriptions?${q}`, { headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` } }).then((x) => x.json());
      for (const s of r.data || []) {
        if (!["active", "trialing", "past_due"].includes(s.status) || !s.customer?.email) continue;
        rows.push({
          email: s.customer.email.toLowerCase(), stripe_customer_id: s.customer.id, stripe_subscription_id: s.id,
          plan: s.items?.data?.[0]?.price?.recurring?.interval || null, status: s.status,
          current_period_end: new Date(s.current_period_end * 1000).toISOString(), source: "substack-import",
        });
      }
      after = r.has_more ? r.data.at(-1).id : null;
    } while (after);
  }
  console.log(`paid members: ${rows.length}`);
  if (rows.length) await db("tribune_members?on_conflict=email", rows, "resolution=merge-duplicates");
}
console.log(DRY ? "Dry run: nothing written." : "Done.");
