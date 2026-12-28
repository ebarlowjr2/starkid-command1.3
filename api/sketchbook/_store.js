// api/sketchbook/_store.js
// Data + storage layer for the Engineering Sketchbook. Deliberately isolated from
// api/content/* and content_items — a sketch is NEVER a content item, blog post, or
// social post. Supabase (service role) in production; in-memory fallback for local dev.

import { getSupabase, isSupabaseConfigured } from '../_lib/supabase.js'

const BUCKET = 'sketchbook-media'
const SIGNED_TTL = 60 * 60 // seconds

// ---- small HTTP helpers (replicated here to keep this namespace self-contained) ----

export function setCors(res, methods = 'GET, POST, PATCH, OPTIONS') {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', methods)
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-OPS-KEY')
}

export function parseBody(req) {
  if (!req.body) return {}
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body)
    } catch {
      return {}
    }
  }
  return req.body
}

// Writes require the ops key. If no key is configured, permit writes ONLY against
// the local in-memory dev store — never allow unauthenticated writes to a real
// (Supabase-backed) deployment, which would leave the admin API publicly writable.
export function requireOps(req, res) {
  const opsKey = process.env.OPS_ACCESS_KEY
  if (!opsKey) {
    if (!isSupabaseConfigured()) return true
    res.status(503).json({ error: 'OPS_ACCESS_NOT_CONFIGURED' })
    return false
  }
  if (req.headers['x-ops-key'] === opsKey) return true
  res.status(401).json({ error: 'OPS_ACCESS_REQUIRED' })
  return false
}

export function slugify(value = '') {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

// ---- normalization + validation ----

// Persist only storage paths. Signed/base64 URLs (thumbUrl/fullUrl) are transient —
// minted on read — so they must never be written into the row's asset JSONB.
function mediaPaths(media = {}) {
  const out = {}
  if (media && media.thumbPath) out.thumbPath = media.thumbPath
  if (media && media.fullPath) out.fullPath = media.fullPath
  return out
}

// Accepts either camelCase (from the admin client) or snake_case and returns a DB row.
export function normalizeEntry(input = {}) {
  const asset = input.asset || {}
  const title = String(input.title || '').trim()
  return {
    slug: slugify(input.slug || title),
    issue_number: Number(input.issueNumber ?? input.issue_number),
    title,
    organization: input.organization || null,
    vehicle: input.vehicle || null,
    system: input.system || null,
    category: input.category || null,
    illustration_type: input.illustrationType || input.illustration_type || 'principle',
    tags: Array.isArray(input.tags) ? input.tags : [],
    summary: input.summary || null,
    explanation: input.explanation || null,
    asset: {
      width: Number(asset.width || 0),
      height: Number(asset.height || 0),
      alt: asset.alt || '',
      transcript: asset.transcript || '',
      illustrationNote: asset.illustrationNote || '',
      media: mediaPaths(asset.media),
    },
    tour_title: input.tourTitle || input.tour_title || 'Follow the flow',
    stops: Array.isArray(input.stops) ? input.stops : [],
    reflection: input.reflection || null,
    sources: Array.isArray(input.sources) ? input.sources : [],
    status: input.status === 'published' ? 'published' : 'draft',
  }
}

export function validateForCreate(row) {
  const errors = []
  if (!row.slug) errors.push('A unique slug is required.')
  if (!Number.isInteger(row.issue_number) || row.issue_number < 1) {
    errors.push('A positive issue number is required.')
  }
  if (!row.title) errors.push('Title is required.')
  if (!row.category) errors.push('A primary category is required.')
  return errors
}

export function validateForPublish(row) {
  const errors = []
  const asset = row.asset || {}
  if (!asset.alt) errors.push('Alt text is required to publish.')
  if (!row.explanation) errors.push('An explanation is required to publish.')
  if (!Array.isArray(row.sources) || row.sources.length === 0) {
    errors.push('At least one source is required to publish.')
  }
  if (!(asset.width > 0) || !(asset.height > 0)) errors.push('Image dimensions are required to publish.')
  if (!asset.media || !asset.media.fullPath) errors.push('An uploaded image is required to publish.')
  const stops = Array.isArray(row.stops) ? row.stops : []
  stops.forEach((s, i) => {
    const r = s?.rect
    const ok = Array.isArray(r) && r.length === 4 && r[2] > 0 && r[3] > 0 &&
      r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= 1.000001 && r[1] + r[3] <= 1.000001
    if (!ok) errors.push(`Focus region ${i + 1} has an invalid rectangle.`)
  })
  return errors
}

// ---- media (private bucket; signed URLs minted per request) ----

function dataUrlToBuffer(dataUrl = '') {
  const comma = dataUrl.indexOf(',')
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  return Buffer.from(b64, 'base64')
}

// Store browser-generated variants in the private bucket. Returns storage paths.
export async function storeMedia({ slug, thumbBase64, fullBase64, contentType = 'image/png' }) {
  const safe = slugify(slug) || 'untitled'
  const ext = contentType.includes('jpeg') ? 'jpg' : 'png'
  const thumbPath = `drafts/${safe}/thumb.${ext}`
  const fullPath = `drafts/${safe}/full.${ext}`

  if (!isSupabaseConfigured()) {
    memory.media.set(thumbPath, thumbBase64)
    memory.media.set(fullPath, fullBase64)
    return { thumbPath, fullPath }
  }

  const supabase = getSupabase()
  for (const [path, data] of [[thumbPath, thumbBase64], [fullPath, fullBase64]]) {
    if (!data) continue
    const { error } = await supabase.storage
      .from(BUCKET)
      .upload(path, dataUrlToBuffer(data), { contentType, upsert: true })
    if (error) throw error
  }
  return { thumbPath, fullPath }
}

// Inject short-lived signed URLs for an entry's media. Safe to call for any entry
// the caller is already authorized to see (public endpoints only return published).
export async function signEntryMedia(entry, { thumbOnly = false } = {}) {
  const media = entry?.asset?.media
  if (!media || (!media.thumbPath && !media.fullPath)) return entry

  if (!isSupabaseConfigured()) {
    return {
      ...entry,
      asset: {
        ...entry.asset,
        media: {
          ...media,
          thumbUrl: media.thumbPath ? memory.media.get(media.thumbPath) || '' : '',
          fullUrl: !thumbOnly && media.fullPath ? memory.media.get(media.fullPath) || '' : '',
        },
      },
    }
  }

  const supabase = getSupabase()
  const sign = async (path) => {
    if (!path) return ''
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_TTL)
    if (error) return ''
    return data?.signedUrl || ''
  }
  const [thumbUrl, fullUrl] = await Promise.all([
    sign(media.thumbPath),
    thumbOnly ? Promise.resolve('') : sign(media.fullPath),
  ])
  return { ...entry, asset: { ...entry.asset, media: { ...media, thumbUrl, fullUrl } } }
}

// ---- in-memory fallback store ----
const memory = {
  entries: [],
  media: new Map(),
}

// ---- CRUD ----

export async function listEntries({ includeDrafts = false } = {}) {
  let entries
  if (isSupabaseConfigured()) {
    const supabase = getSupabase()
    let query = supabase.from('sketchbook_entries').select('*').order('published_at', {
      ascending: false,
      nullsFirst: false,
    })
    if (!includeDrafts) query = query.eq('status', 'published')
    const { data, error } = await query
    if (error) throw error
    entries = data || []
  } else {
    entries = memory.entries.filter((e) => includeDrafts || e.status === 'published')
  }
  // Public list renders thumbnails only, so skip minting full-res signed URLs there;
  // admin (includeDrafts) needs the full image for the editor preview.
  return Promise.all(entries.map((e) => signEntryMedia(e, { thumbOnly: !includeDrafts })))
}

export async function getEntry(slug, { includeDrafts = false } = {}) {
  let entry
  if (isSupabaseConfigured()) {
    const supabase = getSupabase()
    const { data, error } = await supabase
      .from('sketchbook_entries')
      .select('*')
      .eq('slug', slug)
      .maybeSingle()
    if (error) throw error
    entry = data
  } else {
    entry = memory.entries.find((e) => e.slug === slug) || null
  }
  if (!entry) return null
  if (!includeDrafts && entry.status !== 'published') return null
  return signEntryMedia(entry)
}

export async function createEntry(input) {
  const row = normalizeEntry(input)
  const errors = validateForCreate(row)
  if (errors.length) {
    const error = new Error(errors.join(' '))
    error.status = 400
    throw error
  }
  if (isSupabaseConfigured()) {
    const supabase = getSupabase()
    const { data, error } = await supabase.from('sketchbook_entries').insert(row).select('*').single()
    if (error) throw error
    return signEntryMedia(data)
  }
  const now = new Date().toISOString()
  const record = { ...row, id: crypto.randomUUID(), published_at: null, created_at: now, updated_at: now }
  memory.entries.unshift(record)
  return signEntryMedia(record)
}

export async function updateEntry(slug, updates = {}) {
  const action = updates.action
  const current = isSupabaseConfigured()
    ? await (async () => {
        const { data } = await getSupabase().from('sketchbook_entries').select('*').eq('slug', slug).maybeSingle()
        return data
      })()
    : memory.entries.find((e) => e.slug === slug)
  if (!current) {
    const error = new Error('Sketch not found.')
    error.status = 404
    throw error
  }

  let patch
  if (action === 'publish') {
    const row = { ...current, ...normalizeEntry({ ...entryToInput(current) }) }
    const errors = validateForPublish(row)
    if (errors.length) {
      const error = new Error(errors.join(' '))
      error.status = 400
      throw error
    }
    patch = { status: 'published', published_at: current.published_at || new Date().toISOString() }
  } else if (action === 'unpublish') {
    patch = { status: 'draft' }
  } else {
    const normalized = normalizeEntry({ ...entryToInput(current), ...updates })
    patch = normalized
    delete patch.status // status only changes via publish/unpublish
  }

  if (isSupabaseConfigured()) {
    const supabase = getSupabase()
    const { data, error } = await supabase
      .from('sketchbook_entries')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('slug', slug)
      .select('*')
      .single()
    if (error) throw error
    return signEntryMedia(data)
  }
  const i = memory.entries.findIndex((e) => e.slug === slug)
  memory.entries[i] = { ...memory.entries[i], ...patch, updated_at: new Date().toISOString() }
  return signEntryMedia(memory.entries[i])
}

// Convert a stored row back to the camelCase shape normalizeEntry expects, so
// publish/patch re-validate against the full current record.
function entryToInput(row = {}) {
  return {
    slug: row.slug,
    issueNumber: row.issue_number,
    title: row.title,
    organization: row.organization,
    vehicle: row.vehicle,
    system: row.system,
    category: row.category,
    illustrationType: row.illustration_type,
    tags: row.tags,
    summary: row.summary,
    explanation: row.explanation,
    asset: row.asset,
    tourTitle: row.tour_title,
    stops: row.stops,
    reflection: row.reflection,
    sources: row.sources,
    status: row.status,
  }
}
