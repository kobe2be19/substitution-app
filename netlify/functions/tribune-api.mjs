// The Substitution Tribune API (substitution.app proxies /api/* here).
//   GET  /api/tribune/article?slug=   members: the paid part of a published piece
//   GET  /api/tribune/me              signed-in reader: email and membership
//   POST /api/tribune/checkout        signed-in reader: Stripe Checkout for {plan: "month"|"year"}
//   POST /api/tribune/portal          member: Stripe billing portal
//   POST /api/tribune/subscribe       free newsletter sign-up {email}
//   GET  /api/tribune/unsubscribe     one-click unsubscribe from the newsletter
//   GET  /api/tribune/feed            RSS of published pieces (homepage strip, readers)
//   POST /api/tribune/submit          Grok: submit a draft (header X-Tribune-Key). Never publishes.
//   GET  /api/tribune/status?id=      Grok: a draft's status (header X-Tribune-Key)
//   POST /api/tribune/review          editor: approve or send back (one-time token from the email)
//   POST /api/tribune/stripe-webhook  Stripe: keeps tribune_members in sync with subscriptions
import {
  env, json, SITE_URL, db, lower, isEmail, sha256, token, safeEqual, slugify, esc, cleanHtml,
  signedInEmail, membership, articleBySlug, publishedList, articleUrl, sendEmail, EDITOR, publishAndSend,
} from "../lib/tribune.mjs";
import { stripe, verifyStripeSignature } from "../lib/shared.mjs";

const SERIES = new Set(["Analytics", "The Whiteboard", "Bench Notes", "The Ledger"]);
const httpsUrl = (u) => /^https:\/\/[^\s"'<>]+$/.test(String(u || ""));

async function body(req) { try { return await req.json(); } catch { return {}; } }
const grokOk = (req) => safeEqual(req.headers.get("x-tribune-key"), env("TRIBUNE_SUBMIT_KEY"));

async function addSubscriber(email, source) {
  await db("tribune_subscribers?on_conflict=email", {
    method: "POST", prefer: "resolution=ignore-duplicates",
    body: { email, source },
  });
  // Someone who unsubscribed and signs up again on purpose is active again.
  await db(`tribune_subscribers?email=eq.${encodeURIComponent(email)}&status=eq.unsubscribed`, {
    method: "PATCH", body: { status: "active", unsubscribed_at: null, consent_at: new Date().toISOString() },
  });
}

const routes = {
  "GET article": async (req, url) => {
    const email = await signedInEmail(req);
    if (!email) return json({ error: "Sign in to keep reading." }, 401);
    const { member } = await membership(email);
    const a = await articleBySlug(url.searchParams.get("slug") || "", { withBody: true });
    if (!a) return json({ error: "Not found" }, 404);
    if (!member && !a.is_free) return json({ error: "Membership required." }, 403);
    return json({ body_html: cleanHtml(a.body_html) }, 200, { "Cache-Control": "private, no-store" });
  },

  "GET me": async (req) => {
    const email = await signedInEmail(req);
    if (!email) return json({ email: null }, 401);
    const { member, row } = await membership(email);
    return json({ email, member, plan: row?.plan || null, renews: row?.current_period_end || null }, 200, { "Cache-Control": "private, no-store" });
  },

  "POST checkout": async (req) => {
    const email = await signedInEmail(req);
    if (!email) return json({ error: "Sign in first." }, 401);
    if ((await membership(email)).member) return json({ error: "Your membership is already active." }, 409);
    const { plan } = await body(req);
    const price = plan === "month" ? env("TRIBUNE_PRICE_MONTHLY") : env("TRIBUNE_PRICE_ANNUAL");
    if (!price) return json({ error: "Membership isn't open yet." }, 503);
    const existing = (await membership(email)).row?.stripe_customer_id;
    const session = await stripe("/v1/checkout/sessions", {
      params: {
        mode: "subscription",
        line_items: [{ price, quantity: 1 }],
        ...(existing ? { customer: existing } : { customer_email: email }),
        client_reference_id: email,
        success_url: `${SITE_URL()}/tribune/account?welcome=1`,
        cancel_url: `${SITE_URL()}/tribune/account`,
        allow_promotion_codes: true,
        automatic_tax: { enabled: env("STRIPE_TAX", "true") !== "false" },
        metadata: { source: "substitution-tribune", email },
        subscription_data: { metadata: { source: "substitution-tribune", email } },
      },
    });
    return json({ url: session.url });
  },

  "POST portal": async (req) => {
    const email = await signedInEmail(req);
    const row = email && (await membership(email)).row;
    if (!row?.stripe_customer_id) return json({ error: "No billing account yet." }, 404);
    const s = await stripe("/v1/billing_portal/sessions", {
      params: { customer: row.stripe_customer_id, return_url: `${SITE_URL()}/tribune/account` },
    });
    return json({ url: s.url });
  },

  "POST subscribe": async (req) => {
    const email = lower((await body(req)).email);
    if (!isEmail(email)) return json({ error: "Please enter a valid email." }, 400);
    await addSubscriber(email, "site");
    return json({ ok: true });
  },

  "GET unsubscribe": async (_req, url) => {
    const email = lower(url.searchParams.get("e"));
    const t = url.searchParams.get("t") || "";
    const rows = await db(`tribune_subscribers?email=eq.${encodeURIComponent(email)}&select=unsubscribe_token`);
    if (rows?.[0] && safeEqual(rows[0].unsubscribe_token, t)) {
      await db(`tribune_subscribers?email=eq.${encodeURIComponent(email)}`, {
        method: "PATCH", body: { status: "unsubscribed", unsubscribed_at: new Date().toISOString() },
      });
    }
    return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:17px Georgia,serif;max-width:560px;margin:80px auto;padding:0 24px">
<h1>You're unsubscribed.</h1><p>You won't get Tribune emails anymore. A paid membership, if you have one, isn't affected.</p><p><a href="/tribune">The Substitution Tribune</a></p>`,
      { headers: { "Content-Type": "text/html; charset=utf-8" } });
  },
  "POST unsubscribe": async (req, url) => routes["GET unsubscribe"](req, url), // one-click (RFC 8058)

  "GET feed": async () => {
    const items = await publishedList(20);
    const site = SITE_URL();
    const xml = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>
<title>The Substitution Tribune</title><link>${site}/tribune</link>
<description>Analysis, strategy and the decisions that swing games.</description>
${items.map((a) => `<item><title>${esc(a.title)}</title><link>${esc(articleUrl(a))}</link><guid>${esc(articleUrl(a))}</guid>
<pubDate>${new Date(a.published_at).toUTCString()}</pubDate><category>${esc(a.series)}</category><description>${esc(a.dek || "")}</description>
${a.cover_url ? `<enclosure url="${esc(a.cover_url)}" type="image/jpeg" length="0"/>` : ""}</item>`).join("\n")}
</channel></rss>`;
    return new Response(xml, { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=300" } });
  },

  // ---- Grok: drafts in, never published without the editor ----
  "POST submit": async (req) => {
    if (!grokOk(req)) return json({ error: "Unauthorized" }, 401);
    const b = await body(req);
    const errors = [];
    if (!b.title) errors.push("title is required");
    if (!b.preview_html) errors.push("preview_html is required");
    if (!b.is_free && !b.body_html) errors.push("body_html is required unless is_free is true");
    if (b.series && !SERIES.has(b.series)) errors.push(`series must be one of: ${[...SERIES].join(", ")}`);
    if (b.cover_url && !httpsUrl(b.cover_url)) errors.push("cover_url must be an https URL");
    if (b.cover_url && !b.cover_credit) errors.push("cover_credit is required with cover_url");
    if (b.publish_at && isNaN(Date.parse(b.publish_at))) errors.push("publish_at must be an ISO date");
    if (b.sources && !Array.isArray(b.sources)) errors.push("sources must be an array of {title,url}");
    const FLAGS = new Set(["injury", "minors", "contentious"]);
    if (b.flags && (!Array.isArray(b.flags) || b.flags.some((f) => !FLAGS.has(f)))) errors.push("flags must be a list of: injury, minors, contentious");
    if (errors.length) return json({ error: "Invalid draft", details: errors }, 400);

    let slug = slugify(b.slug || b.title);
    const taken = await db(`tribune_articles?slug=eq.${encodeURIComponent(slug)}&select=id`);
    if (taken.length) slug = `${slug}-${Date.now().toString(36)}`;

    const t = token();
    const [a] = await db("tribune_articles", {
      method: "POST", prefer: "return=representation",
      body: {
        slug, series: b.series || "Analytics", title: String(b.title).slice(0, 200),
        dek: b.dek ? String(b.dek).slice(0, 300) : null, author: b.author || undefined,
        cover_url: b.cover_url || null, cover_credit: b.cover_credit || null,
        preview_html: cleanHtml(b.preview_html), body_html: cleanHtml(b.body_html || ""),
        is_free: !!b.is_free, sources: b.sources || [], publish_at: b.publish_at || null,
        flags: b.flags || [], note_to_editor: b.note_to_editor ? String(b.note_to_editor).slice(0, 600) : null,
        status: "pending", review_token_hash: sha256(t), submitted_by: String(b.submitted_by || "grok").slice(0, 40),
      },
    });
    const link = `${SITE_URL()}/tribune/review/${a.id}?t=${t}`;
    await sendEmail({
      to: [EDITOR()],
      subject: `${a.flags?.length ? "[Flagged] " : ""}Review: ${a.title}`,
      html: `<p style="font:16px Arial,sans-serif">A new ${esc(a.series)} piece is waiting for your approval. Nothing is published until you approve it.</p>
${a.flags?.length ? `<p style="font:16px Arial,sans-serif"><strong>Flagged: ${esc(a.flags.join(", "))}</strong>${a.note_to_editor ? " · " + esc(a.note_to_editor) : ""}</p>` : ""}
<p style="font:22px Georgia,serif"><strong>${esc(a.title)}</strong></p>${a.dek ? `<p style="font:17px Georgia,serif">${esc(a.dek)}</p>` : ""}
<p><a href="${esc(link)}" style="background:#0b0b0b;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-family:Arial,sans-serif">Review the piece</a></p>`,
    });
    return json({ ok: true, id: a.id, slug: a.slug, status: a.status });
  },

  "GET status": async (req, url) => {
    if (!grokOk(req)) return json({ error: "Unauthorized" }, 401);
    const rows = await db(`tribune_articles?id=eq.${encodeURIComponent(url.searchParams.get("id") || "")}&select=id,slug,status,review_note,published_at,newsletter_sent_at`);
    return rows?.[0] ? json(rows[0]) : json({ error: "Not found" }, 404);
  },

  // ---- Editor ----
  "POST review": async (req) => {
    const { id, t, action, note } = await body(req);
    const rows = await db(`tribune_articles?id=eq.${encodeURIComponent(id || "")}&select=*`);
    const a = rows?.[0];
    if (!a || !safeEqual(sha256(t || ""), a.review_token_hash)) return json({ error: "This review link isn't valid." }, 403);
    if (a.status !== "pending") return json({ error: `Already ${a.status}.` }, 409);
    const now = new Date().toISOString();
    if (action === "reject") {
      await db(`tribune_articles?id=eq.${a.id}`, { method: "PATCH", body: { status: "rejected", reviewed_at: now, review_note: note || null, review_token_hash: null } });
      return json({ ok: true, status: "rejected" });
    }
    if (action !== "approve") return json({ error: "Unknown action" }, 400);
    const later = a.publish_at && new Date(a.publish_at) > new Date();
    await db(`tribune_articles?id=eq.${a.id}`, {
      method: "PATCH",
      // Approved pieces are "scheduled"; the publisher (tribune-cron) retries any that fail below.
      body: { status: "scheduled", publish_at: later ? a.publish_at : now, reviewed_at: now, review_note: note || null, review_token_hash: null },
    });
    if (later) return json({ ok: true, status: "scheduled" });
    await publishAndSend(a);
    return json({ ok: true, status: "published" });
  },

  // ---- Stripe ----
  // Subscribe the endpoint to: checkout.session.completed, customer.subscription.created,
  // customer.subscription.updated, customer.subscription.deleted.
  "POST stripe-webhook": async (req) => {
    const raw = await req.text();
    if (!verifyStripeSignature(raw, req.headers.get("stripe-signature"), env("TRIBUNE_STRIPE_WEBHOOK_SECRET"))) {
      return json({ error: "Bad signature" }, 400);
    }
    const event = JSON.parse(raw);
    const obj = event.data?.object || {};
    let subId = null;
    if (event.type === "checkout.session.completed") {
      if (obj.metadata?.source !== "substitution-tribune") return json({ received: true, ignored: "not tribune" });
      subId = obj.subscription;
    } else if (event.type.startsWith("customer.subscription.")) {
      subId = obj.id;
    } else return json({ received: true, ignored: event.type });
    if (!subId) return json({ received: true });

    // Re-read from Stripe instead of trusting the payload.
    const sub = await stripe(`/v1/subscriptions/${subId}`, { method: "GET", params: { expand: ["customer"] } });
    const prices = [env("TRIBUNE_PRICE_MONTHLY"), env("TRIBUNE_PRICE_ANNUAL"), ...env("TRIBUNE_LEGACY_PRICES", "").split(",")]
      .map((x) => (x || "").trim()).filter(Boolean);
    const item = sub.items?.data?.[0];
    const isTribune = sub.metadata?.source === "substitution-tribune" || prices.includes(item?.price?.id);
    if (!isTribune) return json({ received: true, ignored: "not a tribune subscription" });

    const email = lower(sub.metadata?.email || sub.customer?.email);
    if (!email) return json({ error: "No email on subscription" }, 500);
    await db("tribune_members?on_conflict=email", {
      method: "POST", prefer: "resolution=merge-duplicates",
      body: {
        email, stripe_customer_id: sub.customer?.id || sub.customer, stripe_subscription_id: sub.id,
        plan: item?.price?.recurring?.interval || null, status: sub.status,
        current_period_end: sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null,
        source: sub.metadata?.source === "substitution-tribune" ? "stripe" : "substack-import",
        updated_at: new Date().toISOString(),
      },
    });
    if (["active", "trialing"].includes(sub.status)) await addSubscriber(email, "checkout");
    return json({ received: true, email, status: sub.status });
  },
};


export default async (req) => {
  const url = new URL(req.url);
  const name = url.pathname.replace(/^\/api\/tribune\/?/, "").replace(/\/+$/, "");
  const handler = routes[`${req.method} ${name}`];
  if (!handler) return json({ error: "Not found" }, 404);
  try {
    return await handler(req, url);
  } catch (err) {
    console.error(err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
};

export const config = { path: "/api/tribune/*" };
