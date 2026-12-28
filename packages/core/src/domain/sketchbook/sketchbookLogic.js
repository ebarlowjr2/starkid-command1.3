// Engineering Sketchbook — pure, platform-neutral logic shared by web, mobile and the API.
// No DOM, no React, no fetch. Covers data mapping, validation, sorting, search/filter,
// featured/archive split, link construction, and the focus + zoom/pan math.

export const MIN_SCALE = 1
export const MAX_SCALE = 6
// Leaves a little breathing room around a focused region (matches the reference viewer).
export const FOCUS_PADDING = 0.93

// Internal only (the core barrel already exports a `clamp` from utils/normalize).
const clamp = (n, a, b) => Math.max(a, Math.min(n, b))

// ----- data mapping (snake_case DB row <-> camelCase entry) -----

export function mapRowToEntry(row = {}) {
  if (!row) return null
  return {
    id: row.id,
    slug: row.slug,
    issueNumber: row.issue_number,
    title: row.title,
    organization: row.organization || '',
    vehicle: row.vehicle || '',
    system: row.system || '',
    category: row.category,
    illustrationType: row.illustration_type || 'principle',
    tags: Array.isArray(row.tags) ? row.tags : [],
    summary: row.summary || '',
    explanation: row.explanation || '',
    asset: row.asset || { width: 0, height: 0, alt: '' },
    tourTitle: row.tour_title || 'Follow the flow',
    stops: Array.isArray(row.stops) ? row.stops : [],
    reflection: row.reflection || null,
    sources: Array.isArray(row.sources) ? row.sources : [],
    status: row.status || 'draft',
    publishedAt: row.published_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function mapEntryToRow(entry = {}) {
  return {
    slug: entry.slug,
    issue_number: entry.issueNumber,
    title: entry.title,
    organization: entry.organization || null,
    vehicle: entry.vehicle || null,
    system: entry.system || null,
    category: entry.category,
    illustration_type: entry.illustrationType || 'principle',
    tags: Array.isArray(entry.tags) ? entry.tags : [],
    summary: entry.summary || null,
    explanation: entry.explanation || null,
    asset: entry.asset || {},
    tour_title: entry.tourTitle || 'Follow the flow',
    stops: Array.isArray(entry.stops) ? entry.stops : [],
    reflection: entry.reflection || null,
    sources: Array.isArray(entry.sources) ? entry.sources : [],
    status: entry.status || 'draft',
    published_at: entry.publishedAt || null,
  }
}

export function slugifySketch(value = '') {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

// ----- validation -----

export function isValidRect(rect) {
  if (!Array.isArray(rect) || rect.length !== 4) return false
  const [x, y, w, h] = rect
  if ([x, y, w, h].some((n) => typeof n !== 'number' || Number.isNaN(n))) return false
  if (w <= 0 || h <= 0) return false
  // Must stay within the unit square.
  return x >= 0 && y >= 0 && x + w <= 1 + 1e-6 && y + h <= 1 + 1e-6
}

// Returns an array of human-readable errors. Empty = valid.
// `forPublish` tightens the rules to what the spec requires at publication.
export function validateEntry(entry = {}, { forPublish = false } = {}) {
  const errors = []
  if (!entry.slug || !slugifySketch(entry.slug)) errors.push('A unique slug is required.')
  if (!Number.isInteger(entry.issueNumber) || entry.issueNumber < 1) {
    errors.push('A positive issue number is required.')
  }
  if (!entry.title || !String(entry.title).trim()) errors.push('Title is required.')
  if (!entry.category) errors.push('A primary category is required.')
  if (!entry.illustrationType) errors.push('An illustration type is required.')

  const asset = entry.asset || {}
  if (!(asset.width > 0) || !(asset.height > 0)) {
    errors.push('Image width and height must be positive.')
  }

  const stops = Array.isArray(entry.stops) ? entry.stops : []
  stops.forEach((stop, i) => {
    if (!isValidRect(stop?.rect)) {
      errors.push(`Focus region ${i + 1} ("${stop?.label || stop?.id || i + 1}") has an invalid rectangle.`)
    }
  })

  if (forPublish) {
    if (!asset.alt || !String(asset.alt).trim()) errors.push('Alt text is required to publish.')
    if (!entry.explanation || !String(entry.explanation).trim()) {
      errors.push('An explanation is required to publish.')
    }
    if (!Array.isArray(entry.sources) || entry.sources.length === 0) {
      errors.push('At least one source credit is required to publish.')
    }
    if (!asset.media || !asset.media.fullPath) {
      errors.push('An uploaded image is required to publish.')
    }
  }
  return errors
}

// ----- sorting / featured / archive -----

// Newest first by publication date, stable tie-break on issue number (desc).
export function sortEntries(entries = []) {
  return [...entries].sort((a, b) => {
    const da = a.publishedAt ? new Date(a.publishedAt).getTime() : 0
    const db = b.publishedAt ? new Date(b.publishedAt).getTime() : 0
    if (db !== da) return db - da
    return (b.issueNumber || 0) - (a.issueNumber || 0)
  })
}

// Newest published entry is featured; the rest form the archive. The featured
// entry never appears in the archive. With a single entry the archive is empty.
export function splitFeaturedAndArchive(entries = []) {
  const sorted = sortEntries(entries)
  if (sorted.length === 0) return { featured: null, archive: [] }
  return { featured: sorted[0], archive: sorted.slice(1) }
}

// ----- search / filter -----

export function searchEntries(entries = [], query = '') {
  const q = String(query).trim().toLowerCase()
  if (!q) return entries
  const needle = q.replace(/^#/, '')
  return entries.filter((e) => {
    const haystack = [
      e.title,
      `#${e.issueNumber}`,
      String(e.issueNumber),
      e.organization,
      e.vehicle,
      e.system,
      e.category,
      ...(e.tags || []),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(needle)
  })
}

export function filterEntries(entries = [], { category, company, illustrationType } = {}) {
  return entries.filter((e) => {
    if (category && e.category !== category) return false
    if (company && e.organization !== company) return false
    if (illustrationType && e.illustrationType !== illustrationType) return false
    return true
  })
}

// Facet values present in the collection. Facets with a single value should be
// hidden by the UI (nothing to choose). Values are sorted for stable rendering.
export function getFacets(entries = []) {
  const uniq = (vals) => Array.from(new Set(vals.filter(Boolean))).sort()
  return {
    categories: uniq(entries.map((e) => e.category)),
    companies: uniq(entries.map((e) => e.organization)),
    illustrationTypes: uniq(entries.map((e) => e.illustrationType)),
  }
}

// ----- links / neighbors -----

export function buildCanonicalUrl(slug, baseUrl = 'https://starkidcommand.com') {
  const base = String(baseUrl || '').replace(/\/$/, '')
  return `${base}/explore/engineering-sketchbook/${slug}`
}

// Previous/next by display order (newest first). `prev` is the newer neighbour.
export function buildNeighbors(entries = [], slug) {
  const sorted = sortEntries(entries)
  const i = sorted.findIndex((e) => e.slug === slug)
  if (i === -1) return { prev: null, next: null }
  return {
    prev: i > 0 ? sorted[i - 1] : null,
    next: i < sorted.length - 1 ? sorted[i + 1] : null,
  }
}

// ----- focus + zoom/pan math (device-independent) -----
// All transforms assume a transform-origin at the image's top-left and a base
// image sized to "contain" within the viewport. Ported from the reference viewer
// so web and native behave identically.

// Contain-fit base size of the image inside the viewport.
export function fitBase(vw, vh, iw, ih) {
  const k = Math.min(vw / iw, vh / ih)
  return { k, bw: k * iw, bh: k * ih }
}

// Keep pan within bounds so the image can't be dragged past its own edges.
export function clampPan(dx, dy, scale, bw, bh, vw, vh) {
  const ex = Math.max(0, (bw * scale - vw) / 2)
  const ey = Math.max(0, (bh * scale - vh) / 2)
  return { dx: clamp(dx, -ex, ex), dy: clamp(dy, -ey, ey) }
}

export function fitTransform() {
  return { scale: 1, dx: 0, dy: 0 }
}

// Scale + center a normalized rect to fill the viewport (with padding), clamped.
export function computeFocusTransform(
  rect,
  vw,
  vh,
  iw,
  ih,
  { maxScale = MAX_SCALE, minScale = MIN_SCALE, padding = FOCUS_PADDING } = {}
) {
  if (!vw || !vh || !iw || !ih) return fitTransform()
  const { bw, bh } = fitBase(vw, vh, iw, ih)
  if (!isValidRect(rect)) return fitTransform()
  const [x, y, w, h] = rect
  const scale = clamp(padding * Math.min(vw / (w * bw), vh / (h * bh)), minScale, maxScale)
  const { dx, dy } = clampPan(
    (0.5 - x - w / 2) * bw * scale,
    (0.5 - y - h / 2) * bh * scale,
    scale,
    bw,
    bh,
    vw,
    vh
  )
  return { scale, dx, dy }
}

// Zoom toward a focal point (px,py in viewport pixels), preserving the content
// under that point. Returns a clamped transform.
export function zoomAt(
  prevScale,
  nextScaleRaw,
  px,
  py,
  vw,
  vh,
  iw,
  ih,
  dx,
  dy,
  { minScale = MIN_SCALE, maxScale = MAX_SCALE } = {}
) {
  const scale = clamp(nextScaleRaw, minScale, maxScale)
  const cx = px - vw / 2
  const cy = py - vh / 2
  const ndx = cx - (cx - dx) * (scale / prevScale)
  const ndy = cy - (cy - dy) * (scale / prevScale)
  const { bw, bh } = fitBase(vw, vh, iw, ih)
  return { scale, ...clampPan(ndx, ndy, scale, bw, bh, vw, vh) }
}

// Final translate() for a transform-origin:0 0 image (web) given a transform.
export function translateForTransform(scale, dx, dy, bw, bh, vw, vh) {
  return {
    x: vw / 2 - (bw * scale) / 2 + dx,
    y: vh / 2 - (bh * scale) / 2 + dy,
  }
}
