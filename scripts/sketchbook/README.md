# Engineering Sketchbook — operations

The Engineering Sketchbook (Explore → Engineering Sketchbook) is a dedicated feature
isolated from `content_items` / the blog / the social queue. Sketches live in the
`sketchbook_entries` table; media lives in the private `sketchbook-media` storage bucket
and is served only through short-lived signed URLs minted for **published** rows.

## Pieces

- **DB**: `supabase/migrations/011_create_sketchbook.sql` (table + private bucket).
- **Core**: `packages/core/src/domain/sketchbook/*` (types, pure logic, service, tests).
- **API**: `api/sketchbook/{index,[slug],upload}.js` + `_store.js` (public reads = published
  only; writes require the ops key).
- **Web**: Explore collection + detail pages, and the admin at `/admin/sketchbook`.
- **Mobile**: `SketchbookHubScreen` + `SketchbookDetailScreen`, reached from Explore.

## Migration / rollback

Apply: run `supabase/migrations/011_create_sketchbook.sql` against the project (it creates
the table, indexes, RLS service-role policy, the updated-at trigger, and the
`sketchbook-media` bucket).

Rollback:

```sql
drop table if exists sketchbook_entries cascade;
delete from storage.buckets where id = 'sketchbook-media';
```

(Removing the bucket requires its objects to be deleted first.)

## Seed #01 as a draft (local/staging)

Requires the migration and service-role env. Idempotent on slug; never publishes.

> **Artwork is not committed.** `scripts/sketchbook/assets/` is git-ignored (unpublished
> source art). Before running the importer, drop the handoff files
> `StarKid-Rutherford-Electric-Pumps.png` (and `.svg`) into `scripts/sketchbook/assets/`.

```bash
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
  node scripts/sketchbook/import-rutherford.mjs
```

This uploads the artwork and inserts "Battery-powered rocket pumps" (#01) as an
**unpublished draft**. Review it at `/admin/sketchbook`, then publish when ready. (The seed
uses the original PNG for both image variants; re-upload in the admin to generate a true
downscaled thumbnail.)

## Editor workflow — adding issue #02

1. Sign in to the web admin and open **`/admin/sketchbook`** (an ops key is required; it is
   stored in `sessionStorage` as `ops_session` and sent as `X-OPS-KEY`).
2. Click **+ New sketch**. Fill in slug (auto-kebab-cased), **issue # = 2**, title, company,
   vehicle, system, category, illustration type, tags, summary and explanation.
3. Under **Artwork**, upload the sketch PNG. The browser generates a thumbnail + a capped
   full-res variant and uploads both to the private bucket; image dimensions are captured
   automatically. (If you replace art later, re-check every focus rectangle.)
4. Under **Focus tour**, add each part, then **Draw rect** and drag a rectangle over the
   drawing to set that part's region (stored as normalized coordinates). Give each part a
   label and a one–two sentence explanation. A sketch with no parts is fine — the tour is
   optional.
5. Optionally add **Reflection** (a real conceptual surprise, kept behind "Reveal answer")
   and **Sources** (at least one is required to publish).
6. **Save draft** at any time. Drafts are invisible to readers on web and mobile.
7. When ready, **Publish**. Both apps show the new issue on their next fetch (pull-to-refresh
   on mobile). The newest published issue automatically becomes the featured spotlight; #01
   moves into the archive. **Unpublish** returns it to draft and hides it again.

Issue numbers are stable and unique. Do not reuse a number, and do not publish speculative
internals as verified equipment — choose the "What if?" illustration type for concepts.
