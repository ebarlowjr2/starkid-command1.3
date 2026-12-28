#!/usr/bin/env node
// Repeatable import of Engineering Sketchbook #01 (Rutherford electric pumps) as an
// UNPUBLISHED draft. Idempotent on slug. Never publishes, never creates #02.
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/sketchbook/import-rutherford.mjs
//
// Requires the 011_create_sketchbook migration (table + `sketchbook-media` bucket).
// Note: this seed uploads the original PNG as both the `full` and `thumb` variant
// (no server-side image library). The admin upload flow produces a proper
// downscaled thumbnail; this is a developer seed for a draft only.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const here = dirname(fileURLToPath(import.meta.url))
const BUCKET = 'sketchbook-media'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_KEY).')
  process.exit(1)
}

const supabase = createClient(url, key)
const draft = JSON.parse(readFileSync(join(here, 'Rutherford-01.json'), 'utf8'))
const png = readFileSync(join(here, 'assets', 'StarKid-Rutherford-Electric-Pumps.png'))

const slug = draft.slug
const fullPath = `drafts/${slug}/full.png`
const thumbPath = `drafts/${slug}/thumb.png`

async function main() {
  // 1) Upload media (dev seed: original used for both variants).
  for (const path of [fullPath, thumbPath]) {
    const { error } = await supabase.storage.from(BUCKET).upload(path, png, {
      contentType: 'image/png',
      upsert: true,
    })
    if (error) throw error
  }

  // 2) Upsert the draft row (status forced to draft; never published here).
  const row = {
    slug,
    issue_number: draft.issueNumber,
    title: draft.title,
    organization: draft.organization || null,
    vehicle: draft.vehicle || null,
    system: draft.system || null,
    category: draft.category,
    illustration_type: draft.illustrationType || 'principle',
    tags: draft.tags || [],
    summary: draft.summary || null,
    explanation: draft.explanation || null,
    asset: {
      width: draft.asset.width,
      height: draft.asset.height,
      alt: draft.asset.alt || '',
      transcript: draft.asset.transcript || '',
      illustrationNote: draft.asset.illustrationNote || '',
      media: { thumbPath, fullPath },
    },
    tour_title: draft.tourTitle || 'Follow the flow',
    stops: draft.stops || [],
    reflection: draft.reflection || null,
    sources: draft.sources || [],
    status: 'draft',
    published_at: null,
  }

  const { error } = await supabase.from('sketchbook_entries').upsert(row, { onConflict: 'slug' })
  if (error) throw error

  console.log(`Imported "${draft.title}" (#${draft.issueNumber}) as an unpublished draft.`)
  console.log('Open /admin/sketchbook to review and publish when ready.')
}

main().catch((e) => {
  console.error('Import failed:', e.message)
  process.exit(1)
})
