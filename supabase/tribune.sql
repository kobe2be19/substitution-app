-- The Substitution Tribune: database schema (Supabase / Postgres).
-- Run once in the Supabase SQL editor. Safe to re-run.
-- All access goes through the Netlify functions with the service role key;
-- row level security is on with no public policies, so the anon key can read nothing.

create extension if not exists pgcrypto;

-- Articles. Grok submits drafts; nothing is public until John approves.
create table if not exists tribune_articles (
  id              uuid primary key default gen_random_uuid(),
  slug            text unique not null,
  series          text not null default 'Analytics',          -- Analytics | The Whiteboard | Bench Notes | The Ledger
  title           text not null,
  dek             text,                                       -- one-line standfirst under the headline
  author          text not null default 'The Substitution Tribune',
  cover_url       text,                                       -- social plate / cover image (https)
  cover_credit    text,                                       -- e.g. "Photo: Jane Doe / CC BY 4.0, Wikimedia Commons"
  preview_html    text not null default '',                   -- free part, above the paywall
  body_html       text not null default '',                   -- paid part, members only
  is_free         boolean not null default false,             -- true = whole piece free
  sources         jsonb not null default '[]'::jsonb,         -- [{title,url}] primary sources cited
  flags           text[] not null default '{}',                -- injury | minors | contentious
  note_to_editor  text,
  status          text not null default 'pending'
                  check (status in ('pending','scheduled','published','rejected','withdrawn')),
  publish_at      timestamptz,                                -- optional: approved pieces wait until this time
  review_token_hash text,                                     -- sha256 of the one-time review link token
  submitted_by    text not null default 'grok',
  submitted_at    timestamptz not null default now(),
  reviewed_at     timestamptz,
  review_note     text,
  published_at    timestamptz,
  newsletter_sent_at timestamptz,
  legacy_substack_url text,                                   -- set by the Substack import
  updated_at      timestamptz not null default now()
);
create index if not exists tribune_articles_published_idx on tribune_articles (status, published_at desc);

-- Paid members, keyed by email. Kept in sync by the Stripe webhook.
create table if not exists tribune_members (
  email                  text primary key,                    -- always lower-case
  stripe_customer_id     text,
  stripe_subscription_id text,
  plan                   text,                                -- month | year
  status                 text not null default 'inactive',    -- Stripe subscription status
  current_period_end     timestamptz,
  source                 text not null default 'stripe',      -- stripe | substack-import | comp
  updated_at             timestamptz not null default now()
);

-- Newsletter list (free readers and members). One row per email.
create table if not exists tribune_subscribers (
  email             text primary key,                         -- always lower-case
  status            text not null default 'active' check (status in ('active','unsubscribed','bounced')),
  source            text not null default 'site',             -- site | substack-import | checkout
  consent_at        timestamptz not null default now(),
  unsubscribed_at   timestamptz,
  unsubscribe_token text not null default encode(gen_random_bytes(18), 'hex')
);

alter table tribune_articles    enable row level security;
alter table tribune_members     enable row level security;
alter table tribune_subscribers enable row level security;
-- No policies on purpose: only the service role (server side) can read or write.

-- Only the server (service role) touches these tables. Explicit grants so this works even when
-- "Grant API access to new tables automatically" is off in the project settings.
grant usage on schema public to service_role;
grant select, insert, update, delete on tribune_articles, tribune_members, tribune_subscribers to service_role;
revoke all on tribune_articles, tribune_members, tribune_subscribers from anon, authenticated;
