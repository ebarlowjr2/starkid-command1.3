import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  getPublishedSketches,
  splitFeaturedAndArchive,
  searchEntries,
  filterEntries,
  getFacets,
  ILLUSTRATION_TYPE_LABELS,
} from '@starkid/core'

const ACCENT = '#f59e0b'
const STATE_KEY = 'sketchbook_list_state'

function thumbUrl(entry) {
  return entry?.asset?.media?.thumbUrl || entry?.asset?.media?.fullUrl || ''
}

function Thumb({ entry, height = 150 }) {
  const url = thumbUrl(entry)
  return (
    <div className="sb-thumb" style={{ height }}>
      {url ? (
        <img src={url} alt={entry.asset?.alt || entry.title} loading="lazy" />
      ) : (
        <div className="sb-thumb-fallback" aria-hidden="true">✏️</div>
      )}
    </div>
  )
}

export default function EngineeringSketchbookPage() {
  const nav = useNavigate()
  const saved = useMemo(() => {
    try {
      return JSON.parse(sessionStorage.getItem(STATE_KEY) || '{}')
    } catch {
      return {}
    }
  }, [])

  const [status, setStatus] = useState('loading') // loading | ready | error
  const [entries, setEntries] = useState([])
  const [query, setQuery] = useState(saved.query || '')
  const [category, setCategory] = useState(saved.category || '')
  const [company, setCompany] = useState(saved.company || '')
  const [illus, setIllus] = useState(saved.illus || '')
  const restored = useRef(false)

  useEffect(() => {
    let alive = true
    getPublishedSketches()
      .then((data) => {
        if (!alive) return
        setEntries(data)
        setStatus('ready')
      })
      .catch(() => alive && setStatus('error'))
    return () => {
      alive = false
    }
  }, [])

  // Restore scroll once content is on screen; persist state on change.
  useEffect(() => {
    if (status === 'ready' && !restored.current && saved.scrollY) {
      restored.current = true
      requestAnimationFrame(() => window.scrollTo(0, saved.scrollY))
    }
  }, [status, saved.scrollY])

  const persist = (patch) => {
    const next = { query, category, company, illus, scrollY: window.scrollY, ...patch }
    try {
      sessionStorage.setItem(STATE_KEY, JSON.stringify(next))
    } catch {}
  }

  const facets = useMemo(() => getFacets(entries), [entries])
  const searching = query.trim().length > 0 || category || company || illus

  const results = useMemo(() => {
    const filtered = filterEntries(entries, { category, company, illustrationType: illus })
    return searchEntries(filtered, query)
  }, [entries, query, category, company, illus])

  const { featured, archive } = useMemo(() => splitFeaturedAndArchive(entries), [entries])

  const open = (slug) => {
    persist({ scrollY: window.scrollY })
    nav(`/explore/engineering-sketchbook/${slug}`)
  }

  const reset = () => {
    setQuery('')
    setCategory('')
    setCompany('')
    setIllus('')
    persist({ query: '', category: '', company: '', illus: '' })
  }

  return (
    <div className="sb-page">
      <header className="sb-head">
        <div className="sb-kicker">StarKid Command</div>
        <h1 tabIndex={-1}>Engineering Sketchbook</h1>
        <p>Explore the machines behind spaceflight, one hand-drawn sketch at a time.</p>
      </header>

      <div className="sb-controls" role="search">
        <input
          type="search"
          placeholder="Search title, issue #, company, vehicle, system, tags…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            persist({ query: e.target.value })
          }}
          aria-label="Search sketches"
        />
        {facets.categories.length > 1 && (
          <select value={category} onChange={(e) => { setCategory(e.target.value); persist({ category: e.target.value }) }} aria-label="Filter by category">
            <option value="">All categories</option>
            {facets.categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        {facets.companies.length > 1 && (
          <select value={company} onChange={(e) => { setCompany(e.target.value); persist({ company: e.target.value }) }} aria-label="Filter by company">
            <option value="">All companies</option>
            {facets.companies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        {facets.illustrationTypes.length > 1 && (
          <select value={illus} onChange={(e) => { setIllus(e.target.value); persist({ illus: e.target.value }) }} aria-label="Filter by illustration type">
            <option value="">All types</option>
            {facets.illustrationTypes.map((t) => <option key={t} value={t}>{ILLUSTRATION_TYPE_LABELS[t] || t}</option>)}
          </select>
        )}
        {searching && <button type="button" className="sb-reset" onClick={reset}>Reset</button>}
      </div>

      {status === 'loading' && <p className="sb-note">Loading the sketchbook…</p>}
      {status === 'error' && (
        <p className="sb-note sb-error">Couldn’t reach the sketchbook. Check your connection and try again.</p>
      )}

      {status === 'ready' && entries.length === 0 && (
        <p className="sb-note">No sketches published yet. Check back soon.</p>
      )}

      {/* Search / filter mode: one flat list (featured included if it matches). */}
      {status === 'ready' && entries.length > 0 && searching && (
        results.length === 0 ? (
          <p className="sb-note">No sketches match that search. <button className="sb-linkbtn" onClick={reset}>Clear</button></p>
        ) : (
          <div className="sb-grid">
            {results.map((e) => (
              <ArchiveCard key={e.slug} entry={e} onOpen={() => open(e.slug)} />
            ))}
          </div>
        )
      )}

      {/* Default mode: featured spotlight + archive grid. */}
      {status === 'ready' && entries.length > 0 && !searching && (
        <>
          {featured && (
            <article className="sb-featured" onClick={() => open(featured.slug)} tabIndex={0}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && open(featured.slug)}>
              <Thumb entry={featured} height={340} />
              <div className="sb-featured-body">
                <div className="sb-featured-kicker">Latest sketch · #{String(featured.issueNumber).padStart(2, '0')}</div>
                <h2>{featured.title}</h2>
                <div className="sb-sub">{[featured.organization, featured.vehicle].filter(Boolean).join(' · ')}</div>
                <div className="sb-topic">{featured.category}{featured.illustrationType ? ` · ${ILLUSTRATION_TYPE_LABELS[featured.illustrationType] || ''}` : ''}</div>
                {featured.summary && <p className="sb-hook">{featured.summary}</p>}
                <button className="sb-open">Open sketch →</button>
              </div>
            </article>
          )}

          {archive.length > 0 && (
            <>
              <h3 className="sb-archive-title">Earlier issues</h3>
              <div className="sb-grid">
                {archive.map((e) => (
                  <ArchiveCard key={e.slug} entry={e} onOpen={() => open(e.slug)} />
                ))}
              </div>
            </>
          )}
        </>
      )}

      <style>{`
        .sb-page { max-width: 1200px; margin: 0 auto; padding: 24px 18px 56px; color: #e6edf6; }
        .sb-head { margin: 8px 0 20px; }
        .sb-kicker { font-size: 12px; letter-spacing: .3em; color: ${ACCENT}; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
        .sb-head h1 { font-size: clamp(30px, 5vw, 52px); margin: 10px 0 8px; }
        .sb-head p { color: rgba(255,255,255,.72); max-width: 640px; }
        .sb-controls { display: flex; flex-wrap: wrap; gap: 10px; margin: 18px 0 26px; }
        .sb-controls input[type=search] { flex: 1 1 280px; min-width: 220px; }
        .sb-controls input, .sb-controls select { background: rgba(8,12,24,.7); border: 1px solid rgba(245,158,11,.3); color: #e6edf6; border-radius: 10px; padding: 10px 12px; font-size: 14px; }
        .sb-controls select { cursor: pointer; }
        .sb-reset, .sb-linkbtn { background: rgba(245,158,11,.14); border: 1px solid rgba(245,158,11,.4); color: ${ACCENT}; border-radius: 10px; padding: 10px 14px; cursor: pointer; font-weight: 700; }
        .sb-linkbtn { padding: 2px 8px; }
        .sb-note { color: rgba(255,255,255,.72); padding: 24px 0; }
        .sb-error { color: #fca5a5; }
        .sb-featured { display: grid; grid-template-columns: minmax(240px, 380px) 1fr; gap: clamp(18px, 4vw, 48px); align-items: center; padding: 22px; border-radius: 18px; cursor: pointer; margin-bottom: 36px;
          background: linear-gradient(135deg, rgba(245,158,11,.14), rgba(34,211,238,.08)); border: 2px solid rgba(245,158,11,.4); transition: transform .15s ease; }
        .sb-featured:hover, .sb-featured:focus-visible { transform: translateY(-2px); outline: none; }
        .sb-featured-kicker { font-size: 11px; letter-spacing: .18em; color: ${ACCENT}; font-family: ui-monospace, monospace; }
        .sb-featured-body h2 { font-size: clamp(22px, 3.4vw, 34px); margin: 8px 0; }
        .sb-sub { color: #cbd5e1; font-weight: 600; }
        .sb-topic { color: rgba(255,255,255,.55); font-size: 13px; margin-top: 4px; }
        .sb-hook { color: rgba(255,255,255,.78); margin: 12px 0; max-width: 560px; line-height: 1.5; }
        .sb-open { background: rgba(245,158,11,.2); border: 1px solid rgba(245,158,11,.5); color: ${ACCENT}; border-radius: 10px; padding: 10px 16px; font-weight: 700; cursor: pointer; }
        .sb-archive-title { font-size: 14px; letter-spacing: .14em; text-transform: uppercase; color: rgba(255,255,255,.6); margin: 8px 0 14px; }
        .sb-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
        .sb-card { text-align: left; background: rgba(8,12,24,.55); border: 1px solid rgba(245,158,11,.22); border-radius: 14px; overflow: hidden; cursor: pointer; color: inherit; padding: 0; transition: transform .15s ease, border-color .15s ease; }
        .sb-card:hover, .sb-card:focus-visible { transform: translateY(-2px); border-color: rgba(245,158,11,.5); outline: none; }
        .sb-card-body { padding: 12px 14px 16px; }
        .sb-card-issue { font-size: 11px; letter-spacing: .16em; color: ${ACCENT}; font-family: ui-monospace, monospace; }
        .sb-card-title { font-size: 16px; font-weight: 700; margin: 4px 0; }
        .sb-card-sub { font-size: 12px; color: rgba(255,255,255,.6); }
        .sb-thumb { width: 100%; background: #f4f1ea; display: flex; align-items: center; justify-content: center; overflow: hidden; }
        .sb-thumb img { width: 100%; height: 100%; object-fit: contain; display: block; }
        .sb-thumb-fallback { font-size: 40px; opacity: .5; }
        @media (max-width: 900px) { .sb-grid { grid-template-columns: repeat(2, 1fr); } }
        @media (max-width: 560px) {
          .sb-grid { grid-template-columns: 1fr; }
          .sb-featured { grid-template-columns: 1fr; }
        }
        @media (prefers-reduced-motion: reduce) { .sb-featured, .sb-card { transition: none; } }
      `}</style>
    </div>
  )
}

function ArchiveCard({ entry, onOpen }) {
  return (
    <button className="sb-card" onClick={onOpen} aria-label={`Open ${entry.title}`}>
      <Thumb entry={entry} height={150} />
      <div className="sb-card-body">
        <div className="sb-card-issue">#{String(entry.issueNumber).padStart(2, '0')}</div>
        <div className="sb-card-title">{entry.title}</div>
        <div className="sb-card-sub">{[entry.organization, entry.category].filter(Boolean).join(' · ')}</div>
      </div>
    </button>
  )
}
