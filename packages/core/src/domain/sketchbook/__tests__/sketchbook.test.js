import { describe, expect, test } from 'vitest'
import {
  mapRowToEntry,
  mapEntryToRow,
  isValidRect,
  validateEntry,
  sortEntries,
  splitFeaturedAndArchive,
  searchEntries,
  filterEntries,
  getFacets,
  buildCanonicalUrl,
  buildNeighbors,
  fitBase,
  clampPan,
  computeFocusTransform,
  zoomAt,
  fitTransform,
  MAX_SCALE,
} from '../sketchbookLogic.js'

const rutherfordRow = {
  id: 'uuid-1',
  slug: 'rutherford-electric-pumps',
  issue_number: 1,
  title: 'Battery-powered rocket pumps',
  organization: 'Rocket Lab',
  vehicle: 'Electron',
  system: 'Rutherford engine',
  category: 'Propulsion',
  illustration_type: 'principle',
  tags: ['electric pumps', 'LOX'],
  summary: 'How do batteries help a rocket lift off?',
  explanation: 'Lithium-polymer batteries power two motors...',
  asset: { width: 2464, height: 3080, alt: 'Rutherford schematic', media: { fullPath: 'x/full.png' } },
  tour_title: 'Follow the flow',
  stops: [{ id: 'battery', label: 'Battery pack', text: '...', rect: [0.33, 0.117, 0.34, 0.336] }],
  reflection: { question: 'Q?', answer: 'A.' },
  sources: [{ label: 'Rocket Lab', url: 'https://example.com' }],
  status: 'published',
  published_at: '2026-01-02T00:00:00Z',
}

function makeEntry(n, overrides = {}) {
  return {
    slug: `sketch-${n}`,
    issueNumber: n,
    title: `Sketch ${n}`,
    organization: n % 2 ? 'Rocket Lab' : 'SpaceX',
    vehicle: 'Vehicle',
    system: 'System',
    category: n % 2 ? 'Propulsion' : 'Robotics',
    illustrationType: 'principle',
    tags: [`tag${n}`],
    asset: { width: 1000, height: 1250, alt: 'alt' },
    stops: [],
    sources: [],
    status: 'published',
    publishedAt: `2026-01-${String((n % 27) + 1).padStart(2, '0')}T00:00:00Z`,
    ...overrides,
  }
}

describe('data mapping', () => {
  test('row <-> entry round trips the shape', () => {
    const entry = mapRowToEntry(rutherfordRow)
    expect(entry.issueNumber).toBe(1)
    expect(entry.illustrationType).toBe('principle')
    expect(entry.tags).toEqual(['electric pumps', 'LOX'])
    const row = mapEntryToRow(entry)
    expect(row.issue_number).toBe(1)
    expect(row.illustration_type).toBe('principle')
    expect(row.status).toBe('published')
  })

  test('tolerates missing optional arrays', () => {
    const entry = mapRowToEntry({ slug: 's', issue_number: 2, title: 'T', category: 'Robotics' })
    expect(entry.stops).toEqual([])
    expect(entry.sources).toEqual([])
    expect(entry.reflection).toBeNull()
  })
})

describe('validation', () => {
  test('valid rects stay inside the unit square with positive size', () => {
    expect(isValidRect([0.33, 0.117, 0.34, 0.336])).toBe(true)
    expect(isValidRect([0.9, 0.9, 0.3, 0.3])).toBe(false) // overflows
    expect(isValidRect([0, 0, 0, 0.5])).toBe(false) // zero width
    expect(isValidRect([0, 0, 1, 1])).toBe(true)
    expect(isValidRect('nope')).toBe(false)
  })

  test('draft validation is lenient, publish validation is strict', () => {
    const draft = mapRowToEntry({ ...rutherfordRow, asset: { width: 2464, height: 3080 }, sources: [] })
    expect(validateEntry(draft)).toEqual([]) // draft ok without alt/sources/media
    const pubErrors = validateEntry(draft, { forPublish: true })
    expect(pubErrors.length).toBeGreaterThan(0)
    expect(pubErrors.join(' ')).toMatch(/source credit/i)
  })

  test('flags an invalid focus rect by position', () => {
    const entry = mapRowToEntry({
      ...rutherfordRow,
      stops: [{ id: 'a', label: 'A', text: '', rect: [0.5, 0.5, 0.9, 0.2] }],
    })
    const errors = validateEntry(entry)
    expect(errors.join(' ')).toMatch(/Focus region 1/)
  })
})

describe('sorting, featured + archive', () => {
  test('empty collection', () => {
    const { featured, archive } = splitFeaturedAndArchive([])
    expect(featured).toBeNull()
    expect(archive).toEqual([])
  })

  test('single entry is featured with empty archive', () => {
    const { featured, archive } = splitFeaturedAndArchive([makeEntry(1)])
    expect(featured.issueNumber).toBe(1)
    expect(archive).toEqual([])
  })

  test('featured is newest and never duplicated in archive', () => {
    const entries = [makeEntry(1), makeEntry(5), makeEntry(3)]
    const { featured, archive } = splitFeaturedAndArchive(entries)
    expect(featured.issueNumber).toBe(5) // latest publishedAt (day 5)
    expect(archive.find((e) => e.issueNumber === 5)).toBeUndefined()
    expect(archive).toHaveLength(2)
  })

  test('stable tie-break on issue number when dates equal', () => {
    const a = makeEntry(2, { publishedAt: '2026-02-01T00:00:00Z' })
    const b = makeEntry(9, { publishedAt: '2026-02-01T00:00:00Z' })
    const sorted = sortEntries([a, b])
    expect(sorted[0].issueNumber).toBe(9)
  })

  test('handles 28 and 100+ entries', () => {
    const many = Array.from({ length: 128 }, (_, i) => makeEntry(i + 1))
    const { featured, archive } = splitFeaturedAndArchive(many)
    expect(archive).toHaveLength(127)
    expect(featured).toBeTruthy()
    const twentyEight = many.slice(0, 28)
    expect(splitFeaturedAndArchive(twentyEight).archive).toHaveLength(27)
  })
})

describe('search + filter + facets', () => {
  const entries = [makeEntry(1), makeEntry(2), makeEntry(3), makeEntry(4)]

  test('search matches title, issue number, org and tags', () => {
    expect(searchEntries(entries, 'Sketch 2')).toHaveLength(1)
    expect(searchEntries(entries, '#3')).toHaveLength(1)
    expect(searchEntries(entries, 'rocket lab').length).toBe(2) // odd issues
    expect(searchEntries(entries, 'tag4')).toHaveLength(1)
    expect(searchEntries(entries, '')).toHaveLength(4)
  })

  test('filter by facet', () => {
    expect(filterEntries(entries, { category: 'Propulsion' })).toHaveLength(2)
    expect(filterEntries(entries, { company: 'SpaceX' })).toHaveLength(2)
    expect(filterEntries(entries, { illustrationType: 'principle' })).toHaveLength(4)
  })

  test('facets collapse to single value when uniform', () => {
    const facets = getFacets(entries)
    expect(facets.illustrationTypes).toEqual(['principle']) // single -> UI hides it
    expect(facets.categories.length).toBe(2)
    expect(facets.companies.length).toBe(2)
  })
})

describe('links + neighbors', () => {
  test('canonical url', () => {
    expect(buildCanonicalUrl('rutherford-electric-pumps', 'https://starkidcommand.com/')).toBe(
      'https://starkidcommand.com/explore/engineering-sketchbook/rutherford-electric-pumps'
    )
  })

  test('prev/next by display order', () => {
    const entries = [makeEntry(1), makeEntry(2), makeEntry(3)] // day 1,2,3 -> sorted 3,2,1
    const { prev, next } = buildNeighbors(entries, 'sketch-2')
    expect(prev.issueNumber).toBe(3) // newer neighbour
    expect(next.issueNumber).toBe(1) // older neighbour
    expect(buildNeighbors(entries, 'missing')).toEqual({ prev: null, next: null })
  })
})

describe('focus + zoom/pan math', () => {
  const VW = 600
  const VH = 500
  const IW = 2464
  const IH = 3080

  test('fitBase contains the image', () => {
    const { bw, bh } = fitBase(VW, VH, IW, IH)
    expect(bw).toBeLessThanOrEqual(VW + 1e-6)
    expect(bh).toBeLessThanOrEqual(VH + 1e-6)
  })

  test('no/invalid rect yields fit transform', () => {
    expect(computeFocusTransform(null, VW, VH, IW, IH)).toEqual(fitTransform())
    expect(computeFocusTransform([0.9, 0.9, 0.5, 0.5], VW, VH, IW, IH)).toEqual(fitTransform())
  })

  test('focusing a region zooms in and stays within bounds', () => {
    const rect = [0.33, 0.117, 0.34, 0.336]
    const t = computeFocusTransform(rect, VW, VH, IW, IH)
    expect(t.scale).toBeGreaterThan(1)
    expect(t.scale).toBeLessThanOrEqual(MAX_SCALE)
    const { bw, bh } = fitBase(VW, VH, IW, IH)
    const clamped = clampPan(t.dx, t.dy, t.scale, bw, bh, VW, VH)
    expect(clamped.dx).toBeCloseTo(t.dx, 6)
    expect(clamped.dy).toBeCloseTo(t.dy, 6)
  })

  test('reaches at least 4x on a small region', () => {
    const t = computeFocusTransform([0.45, 0.45, 0.06, 0.06], VW, VH, IW, IH)
    expect(t.scale).toBeGreaterThanOrEqual(4)
  })

  test('zoomAt clamps to max and keeps pan bounded', () => {
    const z = zoomAt(1, 999, VW / 2, VH / 2, VW, VH, IW, IH, 0, 0)
    expect(z.scale).toBe(MAX_SCALE)
    const { bw, bh } = fitBase(VW, VH, IW, IH)
    const ex = Math.max(0, (bw * z.scale - VW) / 2)
    expect(Math.abs(z.dx)).toBeLessThanOrEqual(ex + 1e-6)
  })
})
