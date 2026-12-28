#!/usr/bin/env node
// One-off: replace Engineering Sketchbook #01's thumbnail with a proper 480px-wide
// variant. The original seed uploaded the full-resolution PNG as the thumbnail too;
// this regenerates ONLY thumb.png and leaves full.png (the original artwork) and the
// database row untouched. Idempotent — safe to re-run.
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/sketchbook/fix-thumbnail.mjs
//
// Uses macOS `sips` for resizing (no image library dependency). Run on macOS.

import { readFileSync, mkdtempSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { createClient } from '@supabase/supabase-js'

const here = dirname(fileURLToPath(import.meta.url))
const BUCKET = 'sketchbook-media'
const SLUG = 'battery-powered-rocket-pumps'
const THUMB_WIDTH = 480

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_KEY).')
  process.exit(1)
}

const source = join(here, 'assets', 'StarKid-Rutherford-Electric-Pumps.png')
const thumbPath = `drafts/${SLUG}/thumb.png`

async function main() {
  // 1) Resize the original to a 480px-wide thumbnail (aspect preserved) via sips.
  const out = join(mkdtempSync(join(tmpdir(), 'sk-thumb-')), 'thumb.png')
  execFileSync('sips', ['--resampleWidth', String(THUMB_WIDTH), source, '--out', out], {
    stdio: 'ignore',
  })
  const thumb = readFileSync(out)

  // 2) Overwrite ONLY the thumbnail object. full.png and the DB row are left as-is.
  const supabase = createClient(url, key)
  const { error } = await supabase.storage.from(BUCKET).upload(thumbPath, thumb, {
    contentType: 'image/png',
    upsert: true,
  })
  if (error) throw error

  console.log(`Replaced ${thumbPath} with a ${THUMB_WIDTH}px thumbnail (${thumb.length} bytes).`)
  console.log('The original full-resolution artwork (full.png) was not modified.')
}

main().catch((e) => {
  console.error('Thumbnail fix failed:', e.message)
  process.exit(1)
})
