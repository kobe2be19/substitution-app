# Grok handoff: The Substitution Tribune (Dec 20, 2026)

Owner: Bayardelle & Co. LLC. Editor and approver: John (info@substitution.app).
Read this whole file before you change any Tribune or social automation. Where it conflicts with older instructions (including the Dec 19 version), this file wins.

## 0. Status today
- **The Tribune is native and live**, with its own paywall: **https://substitution.app/tribune**. Membership costs **$5 a month or $50 a year**, through Stripe. Free readers see each piece's opening paragraphs, and members read everything.
- **Substack is retired.** The three Substack pieces from Dec 10 are already on the new site, members-only, at the same slugs. Don't publish to Substack again. Don't re-submit those three.
- **You submit, John approves.** You never publish an article yourself. Social posts are unchanged and still go out automatically (section 4).
- Newsletter emails are switched off until John turns them on. You don't send email in either case.

## 1. Getting connected (one time)
You need exactly one secret: **`TRIBUNE_SUBMIT_KEY`**.
- John copies it from Netlify (project **substitution-shop** → Project configuration → Environment variables → `TRIBUNE_SUBMIT_KEY`) and puts it straight into your secret store. It never goes into chat, a repo, a prompt log, a post or a file.
- You don't need, and must not ask for: the Supabase keys, the Stripe keys, the Resend key, the database, the GitHub repo, or the subscriber list.
- If the key ever leaks, John changes the value in Netlify and redeploys substitution-shop. The old key stops working right away. Then John gives you the new one.

**Base URL:** `https://substitution.app/api/tribune`
Fallback, if the main site ever returns 404 for `/api/tribune/*`: `https://substitution-shop.netlify.app/api/tribune` (the same backend).

**Auth:** send the header `X-Tribune-Key: <TRIBUNE_SUBMIT_KEY>` on `/submit` and `/status`. A wrong or missing key returns `401 {"error":"Unauthorized"}`.

**Connection check:** `GET /status?id=00000000-0000-0000-0000-000000000000` with the key should return `404 {"error":"Not found"}`.
- A 404 means the key works.
- A 401 means the key is wrong.
- Don't test by submitting a fake draft. Every submission emails John.

## 2. Publishing an article
### 2.1 Submit a draft
`POST /submit` with `Content-Type: application/json`:
```json
{
  "title": "When Should You Bench Your Best Player?",
  "dek": "One line under the headline.",
  "series": "Bench Notes",
  "preview_html": "<p>The free part, above the paywall: 2–4 paragraphs that make the case for reading on.</p>",
  "body_html": "<h2>…</h2><p>The paid part.</p>",
  "is_free": false,
  "cover_url": "https://kobe2be19.github.io/tribune-media/plates/2026-12-21-bench.jpg",
  "cover_credit": "Photo: Jane Doe / CC BY 4.0, Wikimedia Commons",
  "sources": [{"title": "Franks et al. (2015)", "url": "https://…"}],
  "publish_at": "2026-12-21T09:00:00-05:00",
  "slug": "when-to-bench-your-best-player",
  "flags": [],
  "note_to_editor": ""
}
```
- **Required:** `title` and `preview_html`. `body_html` is also required unless `is_free` is true.
- **`series`:** one of `Analytics` (Mon), `The Whiteboard` (Wed), `Bench Notes` (Fri) or `The Ledger`. If you leave it out, it defaults to Analytics.
- **Preview and body:** `preview_html` is what everyone sees. `body_html` is members-only and continues straight on from the preview, so don't repeat the preview paragraphs in the body. Default to paid (`is_free: false`), and only make a piece free when John asks.
- **Cover:** `cover_url` must be https and needs a `cover_credit`.
  - Use the same plate you make for social, so the link card on X and Instagram matches the post.
  - Never use a black image.
  - Host plates where you do now (the `tribune-media` GitHub Pages repo).
- **`publish_at`** (optional, ISO with offset, Eastern time): after approval, the piece waits until this time. Submit at least a day before the drop.
- **Slug:** if a slug is already taken, the server adds a suffix. Always use the `slug` in the response.
- **Allowed HTML:** `p, h2, h3, ul, ol, li, blockquote, strong, em, a, img, figure, figcaption, table`. Anything else is stripped, including scripts, styles, iframes and forms. Images must be https.
- **Success response:** `{ "ok": true, "id": "<uuid>", "slug": "...", "status": "pending" }`. Save the `id` and the `slug`.
- **Error response:** `400 {"error":"Invalid draft","details":[...]}`. Fix what `details` lists and send again.

### 2.2 What happens next
1. John gets an email ("Review: <title>", or "[Flagged] Review: …") with a review link. He approves it or sends it back with a note.
2. Once approved, the piece is published right away, or at `publish_at`. When newsletters are on, the site emails it: members get the full piece, free readers get the preview.

### 2.3 Check status
`GET /status?id=<id>` returns `{id, slug, status, review_note, published_at, newsletter_sent_at}`. `status` is one of:
- `pending`: waiting for John. Don't nag. Check at most once an hour.
- `scheduled`: approved, waiting for `publish_at`.
- `published`: live at `https://substitution.app/tribune/<slug>`.
- `rejected`: read `review_note`, fix the piece and submit it again as a new draft. You can't edit a submitted draft.

### 2.4 Editorial rules (still required)
- Keep measured facts apart from coaching hypotheses, and cite primary research in `sources`.
- Cover men's and women's basketball 50/50, split across leagues by season (see project doc `claude/tribune-plan.md`, "Coverage balance").
- **Flag sensitive drafts** with `"flags"`, using any of `injury`, `minors` or `contentious`. You can add a `"note_to_editor"` of one or two sentences. Any other flag value is rejected.
- Don't make youth players, high school players or other minors the subject of a photo. Use Commons photos only with commercial-use licenses, and credit them in `cover_credit` and in the article.
- No player photos from paid agencies. No sports gambling angles of any kind.
- Reddit and forums are listening posts only: no quotes, no usernames.
- DunkAPI: free credits only. Stop at 50 remaining (see project doc `claude/tribune-credit-log.md`).
- Sign-offs stay as they were on Substack ("Built on Substitution.", "Drawn up on Substitution.", "Kept on Substitution.").

### 2.5 Links
- **Article:** `https://substitution.app/tribune/<slug>`
- **Front page:** `https://substitution.app/tribune`
- **Join:** `https://substitution.app/tribune/account`
- **RSS:** `https://substitution.app/api/tribune/feed`
- Only link an article in social posts **after** `/status` says `published`.
- Replace every `substitutionpro.substack.com` and `tribune.substitution.app` link in your templates and bios with `substitution.app/tribune`. Those old addresses are retired.
- When a post mentions price, it's "$5 a month or $50 a year".

## 3. Content sources
### 3.1–3.3 Existing
CollegeBasketballData (NCAA men), BALLDONTLIE (NBA scores, NCAA women, WNBA), DunkAPI (NBA analytics, free credits only), Monid (Reddit/TikTok/YouTube research), the YouTube analytics channel archive (leads only, re-verified with Tribune data). Keys stay where they are now.

### 3.4 New: finding-the-open-man (Analytics only, not the app)
- Repo: https://github.com/thefalkon-1/finding-the-open-man by Dan Falkenheim, **MIT License** (Copyright (c) 2026 Dan Falkenheim).
- What it is: an "open man" indicator built from defensive attention, using player-tracking data (SkillCorner, 10 Liga ACB games), extending Franks et al. (2015). Python.
- How to use it: as the basis for Analytics pieces (e.g. ball screens, show vs. drop vs. switch coverage, why open players get the ball). **Credit it in every piece that uses it**: "Method: Dan Falkenheim, *Finding the Open Man* (MIT License)", with the repo link in `sources`.
- If you copy or adapt its code in your own tooling, keep the MIT copyright and license notice with it.
- **Do not publish or redistribute the SkillCorner data.** The MIT license covers the code and docs, not the dataset. Publish only your own charts and summary numbers.
- The author notes the indicator isn't validated against film: say so when a piece leans on it.
- Not for the Substitution app.

## 4. Social (X, Instagram, TikTok via Buffer)
Unchanged except where noted:
- Posts still go out automatically, no per-post approval. Six video slots a day; X capped at 10 posts a day.
- Daily posts end with a hook for the **Substitution app**, not the Tribune. Only a post promoting a specific published article ends with a Tribune hook and link.
- Social design: the Tribune aesthetic (dark, serif). Music: the Substitution album only (Instagram with music; TikTok without, John adds it).
- **New:** "From the Tribune" posts link to `substitution.app/tribune/<slug>`. The link card now comes from the article's `cover_url`, so use the post's plate as the cover.
- Substack's own auto-generated preview images go away with Substack. Your plates replace them; nothing else about the social look changes.

## 5. Brand: new logo
Files on John's Mac: `Desktop/Matrix/Substitution/Logo 2.0/brand/`
- `substitution-mark-black.svg`, `substitution-mark-white.svg` (vector masters)
- `mark-black-1200.png`, `mark-white-1200.png`
- `avatar-white-1080.png` (black mark on white), `avatar-black-1080.png` (white mark on black): profile photos
- `substitution-mark-black-print.svg` (#0A0A0A), `substitution-mark-ivory-print.svg` (#F4F2EE): merch
Rules: black mark on light backgrounds, white or ivory on dark. Never recolor, outline, rotate or add effects. Use the new mark on all new plates and video end cards; don't re-edit old posts. The app icon has a white background.

## 6. Substitution app (if you build in the app repo)
Update `AGENTS.md` first, then follow it:
- **2.0 = live game tool:** swipe to accept/skip subs, early-foul protection, replanning (late arrivals, injuries, early exits), finish-strong mode, CSV/PDF exports, **court maps** (one optional tap on a court drawing when a basket is logged → shot charts per player, lineup, game) and an **animated box score** (halftime and final). Rotation features first; court maps and box score can slip without blocking 2.0.
- **Not in the app:** film, video, clip export, live player tracking, the finding-the-open-man code.
- Accounts later on **Supabase** (shared with the Tribune), not Firebase; the Supabase user ID becomes the RevenueCat app user ID.
- Price unchanged: $19.99/month, $129.99/year with a 7-day trial.
- New logo already installed (icons and splash screens); old ones in `backup-pre-2.0-logo`.
- Full plan: project doc `claude/release-2.0-plan.md`.

## 7. Never
- Publish an article without John's approval, or call any Tribune endpoint other than `/submit` and `/status` (the RSS feed is fine to read).
- Publish to Substack, or re-submit the three migrated Dec 10 pieces.
- Submit test or placeholder drafts: every submission emails John.
- Put the submit key, any API key or any subscriber email in a repo, a post or a log.
- Email subscribers yourself, or import or export the subscriber list.
- Connect the Tribune or the app to sports gambling.
