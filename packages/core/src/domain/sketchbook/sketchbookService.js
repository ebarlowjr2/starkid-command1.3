// Engineering Sketchbook — data service. Thin fetch wrappers over /api/sketchbook*,
// shared by web and mobile. Public reads return PUBLISHED entries only (with signed
// media URLs). Admin calls require an ops key and are used by the web admin.

import { getCoreConfig } from '../../config/coreConfig.ts'
import { mapRowToEntry } from './sketchbookLogic.js'

function apiBase() {
  try {
    return (getCoreConfig().apiBase || '').replace(/\/$/, '')
  } catch {
    return ''
  }
}

function opsHeaders(opsKey) {
  const headers = { 'Content-Type': 'application/json' }
  if (opsKey) headers['X-OPS-KEY'] = opsKey
  return headers
}

async function readJson(res) {
  const text = await res.text()
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    return {}
  }
}

// ----- public reads -----

// Published entries, newest first (mapped to camelCase entries with signed media).
export async function getPublishedSketches() {
  const res = await fetch(`${apiBase()}/sketchbook`)
  if (!res.ok) throw new Error(`sketchbook list ${res.status}`)
  const data = await readJson(res)
  return (data.entries || []).map(mapRowToEntry)
}

// A single published entry by slug, or null if not found / not published.
export async function getSketchBySlug(slug) {
  const res = await fetch(`${apiBase()}/sketchbook/${encodeURIComponent(slug)}`)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`sketchbook detail ${res.status}`)
  const data = await readJson(res)
  return data.entry ? mapRowToEntry(data.entry) : null
}

// ----- admin reads/writes (ops key required server-side) -----

// All entries including drafts (admin only).
export async function getAllSketchesAdmin(opsKey) {
  const res = await fetch(`${apiBase()}/sketchbook?admin=1`, { headers: opsHeaders(opsKey) })
  if (!res.ok) throw new Error(`sketchbook admin list ${res.status}`)
  const data = await readJson(res)
  return (data.entries || []).map(mapRowToEntry)
}

export async function createSketch(entry, opsKey) {
  const res = await fetch(`${apiBase()}/sketchbook`, {
    method: 'POST',
    headers: opsHeaders(opsKey),
    body: JSON.stringify(entry),
  })
  const data = await readJson(res)
  if (!res.ok) throw new Error(data.error || `create failed (${res.status})`)
  return data.entry ? mapRowToEntry(data.entry) : null
}

export async function updateSketch(slug, updates, opsKey) {
  const res = await fetch(`${apiBase()}/sketchbook/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    headers: opsHeaders(opsKey),
    body: JSON.stringify(updates),
  })
  const data = await readJson(res)
  if (!res.ok) throw new Error(data.error || `update failed (${res.status})`)
  return data.entry ? mapRowToEntry(data.entry) : null
}

export async function publishSketch(slug, opsKey) {
  return updateSketch(slug, { action: 'publish' }, opsKey)
}

export async function unpublishSketch(slug, opsKey) {
  return updateSketch(slug, { action: 'unpublish' }, opsKey)
}

// Upload browser-generated media variants (base64 data URLs). The server stores
// them in the private bucket via the service role and returns storage paths.
export async function uploadSketchMedia({ slug, thumbBase64, fullBase64, contentType = 'image/png' }, opsKey) {
  const res = await fetch(`${apiBase()}/sketchbook/upload`, {
    method: 'POST',
    headers: opsHeaders(opsKey),
    body: JSON.stringify({ slug, thumbBase64, fullBase64, contentType }),
  })
  const data = await readJson(res)
  if (!res.ok) throw new Error(data.error || `upload failed (${res.status})`)
  return data.media // { thumbPath, fullPath }
}
