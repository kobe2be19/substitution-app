# The Substitution Tribune: native on substitution.app

Replaces Substack. Lives at **substitution.app/tribune**, runs on the existing **substitution-shop** Netlify site (same Stripe account), with **Supabase** for the database and email sign-in and **Resend** for the newsletter. No npm dependencies.

## How it works
- **Grok submits, John approves.** Grok posts drafts to `POST /api/tribune/submit`. Nothing is public: John gets an email with a one-time review link, reads the whole piece at `/tribune/review/<id>`, and taps **Approve and publish** or **Send back** (with a note Grok can read).
- **Approve** publishes the piece (or holds it until `publish_at`) and emails it: members get the whole piece, free readers get the preview and a subscribe button.
- **Paywall:** every article page shows the free preview to everyone (search engines and social cards included). The paid part is only sent from the server to a signed-in reader with an active membership. It never appears in the page source.
- **Membership:** $5/month or $50/year through Stripe Checkout; Stripe's customer portal handles cancelling and card changes. The Stripe webhook keeps `tribune_members` in sync.
- **Sign-in:** email link (Supabase), no passwords.

## Files
| File | What it is |
|---|---|
| `supabase/tribune.sql` | Tables: articles, members, newsletter list. Row level security on, no public access. |
| `netlify/lib/tribune.mjs` | Supabase, Resend, publishing, page template and styles. |
| `netlify/functions/tribune-pages.mjs` | `/tribune`, `/tribune/<slug>`, `/tribune/account`, `/tribune/review/<id>` |
| `netlify/functions/tribune-api.mjs` | `/api/tribune/*`: article, me, checkout, portal, subscribe, unsubscribe, feed, submit, status, review, stripe-webhook |
| `netlify/functions/tribune-cron.mjs` | Every 15 min: publishes approved pieces whose time has come; retries a failed newsletter (last 24 h only). |
| `scripts/import-substack.mjs` | Imports the Substack export (posts, newsletter list, paid members). Never sends email. |

## Setup (in order)
1. **Supabase** (John creates the project, name `substitution`, region US East):
   - SQL editor: run `supabase/tribune.sql`.
   - Authentication → URL Configuration: Site URL `https://substitution.app`; Redirect URLs `https://substitution.app/tribune/account**`.
   - Authentication → SMTP: use Resend's SMTP (host `smtp.resend.com`, user `resend`, password = Resend API key, sender `tribune@substitution.app`). Supabase's built-in email is limited to a few messages an hour, so this step matters.
   - Authentication → Email templates → Magic link: subject "Your Tribune sign-in link".
2. **Resend:** add the domain `substitution.app`, add its DNS records at GoDaddy, wait for "Verified", create an API key.
3. **Stripe:** product "The Substitution Tribune" with two prices, $5/month and $50/year. Webhook endpoint `https://substitution-shop.netlify.app/api/tribune/stripe-webhook` with `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`. Turn on the customer portal (Settings → Billing → Customer portal).
4. **Netlify → substitution-shop → Environment variables** (Production):
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`,
   `TRIBUNE_FROM` = `The Substitution Tribune <tribune@substitution.app>`, `TRIBUNE_EDITOR_EMAIL` = `info@substitution.app`,
   `TRIBUNE_SUBMIT_KEY` (a long random string, shared only with Grok), `TRIBUNE_PRICE_MONTHLY`, `TRIBUNE_PRICE_ANNUAL`,
   `TRIBUNE_STRIPE_WEBHOOK_SECRET`, `TRIBUNE_LEGACY_PRICES` (Substack's price IDs in Stripe, comma-separated),
   and `TRIBUNE_SEND_NEWSLETTER` = `false` until launch day.
5. **Deploy:** commit these files to the `shop-api` branch (as `Bayardelle & Co.`); Netlify builds substitution-shop.
6. **Test** (newsletter off): submit a test draft with curl, approve it, open it signed out and signed in, buy a membership with a Stripe test card in test mode or a 100% promo code, cancel in the portal.
7. **Move the archive:** Substack → Settings → Exports → download. Run
   `node scripts/import-substack.mjs ./export --dry-run`, check the list, run it without `--dry-run`, then with `--members`.
8. **Switch the website** (`substitution-site (black)/netlify.toml`): replace the three Tribune redirects with the block in `site-shop/tribune-redirects.toml`, then deploy the **whole** site folder.
9. **Launch:** set `TRIBUNE_SEND_NEWSLETTER` to `true`.
10. **Substack, last:** do not delete it. See "Leaving Substack" below.

## Leaving Substack (checklist before retiring it)
- **Billing continuity:** Substack bills paid readers on your own Stripe account. Before you stop Substack, confirm in Stripe (and with Substack support) that those subscriptions keep billing after you leave. If they won't, email paid readers a link to re-subscribe natively, with a promo code for their remaining time.
- **Archive and media rights:** the import copies posts; images in posts still point at Substack's image host (substackcdn.com). Re-host the images before closing the account.
- **Subscriber consent:** email everyone once from the new address: "The Tribune now lives at substitution.app/tribune. Same writing, same price. Unsubscribe anytime."
- **Old links:** point `tribune.substitution.app` (GoDaddy DNS) at Netlify and redirect it to `/tribune`. Keep the Substack page up with a pinned "We've moved" post rather than deleting it, so substitutionpro.substack.com links still lead somewhere.
- Turn off the Substack publishing task on the Mac.

## Grok API
See `GROK-HANDOFF.md`.
