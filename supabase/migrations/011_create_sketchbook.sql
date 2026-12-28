-- StarKid Engineering Sketchbook
-- Hand-drawn engineering schematics explored part-by-part via a "Follow the flow" tour.
-- Dedicated table + private storage bucket. Sketches are intentionally isolated from
-- content_items / blog / social — nothing here references those tables.

create table if not exists sketchbook_entries (
  id uuid primary key default gen_random_uuid(),

  slug text unique not null,
  issue_number integer unique not null,

  title text not null,
  organization text,
  vehicle text,
  system text,

  -- one primary category; searchable tags carry the rest
  category text not null,
  -- 'documented' | 'principle' | 'concept'
  illustration_type text not null default 'principle',
  tags text[] default '{}',

  summary text,
  explanation text,

  -- { width, height, alt, transcript, illustrationNote, media: { thumbPath, fullPath } }
  asset jsonb not null default '{}'::jsonb,

  tour_title text default 'Follow the flow',
  -- ordered [{ id, label, text, rect: [left, top, width, height] }]  (fractions of source image)
  stops jsonb not null default '[]'::jsonb,
  -- nullable { question, answer }
  reflection jsonb,
  -- [{ label, url }]
  sources jsonb not null default '[]'::jsonb,

  -- 'draft' | 'published'
  status text not null default 'draft',
  published_at timestamptz,

  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_sketchbook_entries_status on sketchbook_entries(status);
create index if not exists idx_sketchbook_entries_issue on sketchbook_entries(issue_number);
create index if not exists idx_sketchbook_entries_published_at on sketchbook_entries(published_at desc);

alter table sketchbook_entries enable row level security;

-- No public policy: every read and write goes through the service-role API
-- (api/sketchbook/*). Drafts and their media never reach anon/public clients.
create policy "Allow service role full access to sketchbook entries" on sketchbook_entries
  for all using (auth.role() = 'service_role');

drop trigger if exists update_sketchbook_entries_updated_at on sketchbook_entries;
create trigger update_sketchbook_entries_updated_at
  before update on sketchbook_entries
  for each row
  execute function update_updated_at_column();

-- Private media bucket. Thumbnails + full-res PNGs; reached only via short-lived
-- signed URLs the API mints for PUBLISHED rows. Service role bypasses bucket RLS.
insert into storage.buckets (id, name, public)
values ('sketchbook-media', 'sketchbook-media', false)
on conflict (id) do nothing;
