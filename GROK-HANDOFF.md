# Grok handoff: The Substitution Tribune and Substitution (Dec 19, 2026)

Owner: Bayardelle & Co. LLC. Editor and approver: John (info@substitution.app).
Read this whole file before changing your Tribune or social automation. Where it conflicts with older rules, this file wins.

## 1. What changed
1. **The Tribune leaves Substack.** It now lives at **https://substitution.app/tribune** (native, own paywall). Stop publishing to Substack once John flips the switch (section 2.6). Until then, keep the current Substack flow.
2. **Articles need John's approval.** You submit drafts; John approves each one. You never publish an article yourself. (Social posts are unchanged: they still go out automatically, see section 4.)
3. **New logo.** The two-arrow mark replaces the old circle mark everywhere (section 5).
4. **Substitution app 2.0 scope** changed (section 6). Update `AGENTS.md` before working on the app.
5. **New Analytics source:** finding-the-open-man (section 3.4).

## 2. Publishing an article
Base URL: `https://substitution.app/api/tribune`. Auth header: `X-Tribune-Key: <TRIBUNE_SUBMIT_KEY>` (John gives you the key; keep it in your secrets, never in a repo, a post or a log).

### 2.1 Submit a draft
`POST /submit` with JSON:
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
- Required: `title`, `preview_html`, and `body_html` unless `is_free` is true.
- `series` is one of: `Analytics` (Mon), `The Whiteboard` (Wed), `Bench Notes` (Fri), `The Ledger`.
- `cover_url` must be https and needs `cover_credit`. Use the same plate you make for social, so the link preview card on X/Instagram looks like the social post. Never a black image.
- `publish_at` (optional): the piece waits until then after approval. Submit drafts at least a day ahead of the drop.
- HTML only: `p, h2, h3, ul, ol, li, blockquote, strong, em, a, img, figure, figcaption, table`. No scripts, styles, iframes or forms (they're stripped).
- Response: `{ "ok": true, "id": "<uuid>", "slug": "...", "status": "pending" }`. Save the `id`.

### 2.2 Check status
`GET /status?id=<id>` → `status` is `pending` (waiting for John), `scheduled` (approved, waiting for `publish_at`), `published`, or `rejected` (read `review_note`, fix, submit again as a new draft).

### 2.3 Publishing and the newsletter
John approves from the email link. The site then publishes the piece and emails it: members get it in full, free readers get the preview. You don't send newsletters.

### 2.4 Editorial rules (unchanged, still required)
- Measured facts kept apart from coaching hypotheses; primary research cited in `sources`.
- 50/50 men's and women's coverage, split across leagues by season (see `claude/tribune-plan.md` "Coverage balance").
- **Flag sensitive drafts** with `"flags"`: any of `injury`, `minors`, `contentious`, plus an optional `"note_to_editor"` (one or two sentences). John sees both at the top of the review page.
- No youth, high school or minors as subjects of photos. Commons photos: commercial-use licenses only, credit in `cover_credit` and the article.
- No player photos from paid agencies. No sports gambling angles of any kind.
- Reddit and forums are listening posts only: no quotes, no usernames.
- DunkAPI: free credits only, stop at 50 remaining (see the credit log).

### 2.5 Links
- Article URL: `https://substitution.app/tribune/<slug>`. Front page: `https://substitution.app/tribune`. RSS: `https://substitution.app/api/tribune/feed`.
- Only link an article in social posts **after** `GET /status` says `published`.

### 2.6 Switch-over day (John tells you)
1. Turn off the Substack publishing task (the small Claude task on John's Mac; John turns it off).
2. Start submitting through `POST /submit` only.
3. Replace every `substitutionpro.substack.com` / `tribune.substitution.app` link in templates and bios with `substitution.app/tribune`.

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
- Publish an article without John's approval, or call any endpoint other than `/submit` and `/status` for articles.
- Put the submit key, any API key or any subscriber email in a repo, a post or a log.
- Email subscribers yourself, or import or export the subscriber list.
- Connect the Tribune or the app to sports gambling.
