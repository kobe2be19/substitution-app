// Every 15 minutes: publish approved pieces whose time has come (and retry any that failed to send).
// Only pieces the editor approved are ever "scheduled"; drafts stay "pending".
import { db, publishAndSend } from "../lib/tribune.mjs";

export default async () => {
  const now = new Date().toISOString();
  const due = await db(`tribune_articles?status=eq.scheduled&publish_at=lte.${encodeURIComponent(now)}&select=*&order=publish_at.asc&limit=5`);
  for (const a of due) {
    try { await publishAndSend(a); } catch (err) { console.error("publish failed", a.id, err); }
  }
  // A piece published in the last day whose newsletter didn't go out (e.g. email outage) is retried.
  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  const unsent = await db(`tribune_articles?status=eq.published&newsletter_sent_at=is.null&published_at=gte.${encodeURIComponent(dayAgo)}&select=*&limit=5`);
  for (const a of unsent) {
    try { await publishAndSend(a); } catch (err) { console.error("newsletter retry failed", a.id, err); }
  }
  return new Response("ok");
};

export const config = { schedule: "*/15 * * * *" };
