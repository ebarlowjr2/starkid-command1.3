import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  getSketchBySlug,
  getPublishedSketches,
  buildNeighbors,
  buildCanonicalUrl,
  fitBase,
  computeFocusTransform,
  fitTransform,
  zoomAt,
  clampPan,
  translateForTransform,
  ILLUSTRATION_TYPE_LABELS,
} from '@starkid/core'

const ACCENT = '#f59e0b'
const pad = (n) => String(n).padStart(2, '0')
const prefersReducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

// Imperative viewer: scale/dx/dy live in refs for smooth transforms; the current
// stop index + zoom percent live in React state for the surrounding UI. All math
// comes from @starkid/core so web and mobile behave identically.
function SketchViewer({ entry, idx, setIdx, expanded, onToggleExpand }) {
  const boxRef = useRef(null)
  const imgRef = useRef(null)
  const view = useRef({ scale: 1, dx: 0, dy: 0, vw: 0, vh: 0 })
  const pointers = useRef(new Map())
  const drag = useRef({ down: null, moved: false, lastTap: 0 })
  const [percent, setPercent] = useState(100)

  const iw = entry.asset?.width || 1
  const ih = entry.asset?.height || 1
  const stops = entry.stops || []
  const src = entry.asset?.media?.fullUrl || entry.asset?.media?.thumbUrl || ''

  const paint = useCallback((animate = false) => {
    const box = boxRef.current
    const img = imgRef.current
    if (!box || !img) return
    const vw = box.clientWidth
    const vh = box.clientHeight
    view.current.vw = vw
    view.current.vh = vh
    const { bw, bh } = fitBase(vw, vh, iw, ih)
    const clamped = clampPan(view.current.dx, view.current.dy, view.current.scale, bw, bh, vw, vh)
    view.current.dx = clamped.dx
    view.current.dy = clamped.dy
    const { x, y } = translateForTransform(view.current.scale, clamped.dx, clamped.dy, bw, bh, vw, vh)
    img.style.width = `${bw}px`
    img.style.height = `${bh}px`
    img.style.transition = animate && !prefersReducedMotion() ? 'transform 300ms cubic-bezier(.25,.74,.32,1)' : 'none'
    img.style.transform = `translate(${x}px, ${y}px) scale(${view.current.scale})`
    setPercent(Math.round(view.current.scale * 100))
  }, [iw, ih])

  const focus = useCallback((i, animate = true) => {
    const box = boxRef.current
    if (!box) return
    const vw = box.clientWidth
    const vh = box.clientHeight
    const rect = stops[i]?.rect
    const t = i >= 0 && rect ? computeFocusTransform(rect, vw, vh, iw, ih) : fitTransform()
    view.current.scale = t.scale
    view.current.dx = t.dx
    view.current.dy = t.dy
    paint(animate)
  }, [stops, iw, ih, paint])

  // Re-focus the active region whenever it changes, the viewer resizes, or we
  // enter/leave full screen (recompute against the new frame).
  useEffect(() => { focus(idx, true) }, [idx, focus, expanded])
  useEffect(() => {
    const box = boxRef.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => focus(idx, false))
    ro.observe(box)
    return () => ro.disconnect()
  }, [idx, focus])

  const zoom = useCallback((factor, px, py) => {
    const { scale, dx, dy, vw, vh } = view.current
    const cx = px ?? vw / 2
    const cy = py ?? vh / 2
    const next = zoomAt(scale, scale * factor, cx, cy, vw, vh, iw, ih, dx, dy)
    view.current.scale = next.scale
    view.current.dx = next.dx
    view.current.dy = next.dy
    if (next.scale <= 1 && idx >= 0) setIdx(-1)
    paint(false)
  }, [iw, ih, idx, setIdx, paint])

  // wheel zoom
  const onWheel = (e) => {
    e.preventDefault()
    const r = boxRef.current.getBoundingClientRect()
    zoom(Math.exp(-e.deltaY * 0.002), e.clientX - r.x, e.clientY - r.y)
  }

  // pointer drag + pinch
  const track = () => {
    const a = [...pointers.current.values()]
    if (!a.length) return null
    const [p, q = p] = a
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, d: Math.hypot(q.x - p.x, q.y - p.y) }
  }
  const onPointerDown = (e) => {
    if (e.button !== 0) return
    boxRef.current.setPointerCapture(e.pointerId)
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    drag.current.down = track()
    drag.current.moved = pointers.current.size > 1
  }
  const onPointerMove = (e) => {
    if (!pointers.current.has(e.pointerId)) return
    const prior = track()
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const now = track()
    if (drag.current.down && Math.hypot(now.x - drag.current.down.x, now.y - drag.current.down.y) > 4) {
      drag.current.moved = true
    }
    const r = boxRef.current.getBoundingClientRect()
    if (now.d > 0 && prior.d > 0) zoom(now.d / prior.d, now.x - r.x, now.y - r.y)
    if (view.current.scale > 1 && pointers.current.size === 1) {
      view.current.dx += now.x - prior.x
      view.current.dy += now.y - prior.y
      paint(false)
    }
  }
  const endPointer = (e) => {
    pointers.current.delete(e.pointerId)
    if (drag.current.moved || pointers.current.size) return
    const now = Date.now()
    const r = boxRef.current.getBoundingClientRect()
    if (now - drag.current.lastTap < 310) {
      zoom(view.current.scale < 1.1 ? 2.45 : 1 / view.current.scale, e.clientX - r.x, e.clientY - r.y)
      drag.current.lastTap = 0
    } else {
      drag.current.lastTap = now
    }
  }

  const onKeyDown = (e) => {
    const k = e.key
    if (k === 'Escape' && expanded) { onToggleExpand(); return }
    if (!(k === '+' || k === '=' || k === '-' || k === '0' || k === 'Enter' || k.startsWith('Arrow'))) return
    e.preventDefault()
    if (k === 'Enter') onToggleExpand()
    else if (k === '0') setIdx(-1)
    else if (k === '-') zoom(1 / 1.4)
    else if (k === '+' || k === '=') zoom(1.4)
    else {
      view.current.dx += k === 'ArrowLeft' ? 42 : k === 'ArrowRight' ? -42 : 0
      view.current.dy += k === 'ArrowUp' ? 42 : k === 'ArrowDown' ? -42 : 0
      paint(false)
    }
  }

  return (
    <div className={`sb-art${expanded ? ' expanded' : ''}`}>
      <div
        className="sb-canvas"
        ref={boxRef}
        tabIndex={0}
        role="img"
        aria-label={entry.asset?.alt || entry.title}
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onKeyDown={onKeyDown}
      >
        {src ? (
          <img ref={imgRef} src={src} alt="" draggable={false} onLoad={() => focus(idx, false)} />
        ) : (
          <div className="sb-canvas-empty">Image unavailable.</div>
        )}
      </div>
      <div className="sb-tools">
        <div className="sb-zoomgroup">
          <button onClick={() => zoom(1 / 1.46)} aria-label="Zoom out">−</button>
          <output>{percent}%</output>
          <button onClick={() => zoom(1.46)} aria-label="Zoom in">+</button>
        </div>
        <button onClick={() => setIdx(-1)} aria-label="Fit full sheet">Fit</button>
        <button onClick={onToggleExpand} aria-label={expanded ? 'Close full screen' : 'Full screen'}>
          {expanded ? 'Close' : 'Full screen'}
        </button>
      </div>
    </div>
  )
}

export default function SketchbookDetailPage() {
  const { slug } = useParams()
  const nav = useNavigate()
  const [status, setStatus] = useState('loading') // loading | ready | notfound | error
  const [entry, setEntry] = useState(null)
  const [neighbors, setNeighbors] = useState({ prev: null, next: null })
  const [idx, setIdx] = useState(-1)
  const [expanded, setExpanded] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let alive = true
    setStatus('loading')
    Promise.all([getSketchBySlug(slug), getPublishedSketches().catch(() => [])])
      .then(([e, list]) => {
        if (!alive) return
        if (!e) { setStatus('notfound'); return }
        setEntry(e)
        setNeighbors(buildNeighbors(list, slug))
        setStatus('ready')
        setIdx(-1)
      })
      .catch(() => alive && setStatus('error'))
    return () => { alive = false }
  }, [slug])

  // When expanded, lock scroll and exit on Escape from anywhere — a document-level
  // listener so it fires regardless of which viewer control holds focus.
  useEffect(() => {
    if (!expanded) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => { if (e.key === 'Escape') setExpanded(false) }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = prev
      document.removeEventListener('keydown', onKey)
    }
  }, [expanded])

  const canonical = useMemo(() => (entry ? buildCanonicalUrl(entry.slug, window.location.origin) : ''), [entry])

  const share = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: entry.title, url: canonical }); return } catch {}
    }
    try {
      await navigator.clipboard.writeText(canonical)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch {}
  }

  if (status === 'loading') return <div className="sb-detail-note">Loading sketch…</div>
  if (status === 'notfound') return (
    <div className="sb-detail-note">
      <p>That sketch isn’t available.</p>
      <button className="sb-backlink" onClick={() => nav('/explore/engineering-sketchbook')}>← Back to the sketchbook</button>
    </div>
  )
  if (status === 'error') return <div className="sb-detail-note sb-err">Couldn’t load this sketch. Try again.</div>

  const stops = entry.stops || []
  const typeLabel = ILLUSTRATION_TYPE_LABELS[entry.illustrationType] || ''

  return (
    <div className="sb-detail">
      <nav className="sb-crumbs">
        <button onClick={() => nav('/explore/engineering-sketchbook')}>← Engineering Sketchbook</button>
        <span className="sb-issue">#{pad(entry.issueNumber)}</span>
      </nav>

      <div className={`sb-layout${expanded ? ' is-expanded' : ''}`}>
        <SketchViewer entry={entry} idx={idx} setIdx={setIdx} expanded={expanded} onToggleExpand={() => setExpanded((v) => !v)} />

        <aside className="sb-info">
          <div className="sb-kicker">{entry.category}{typeLabel ? ` · ${typeLabel}` : ''}</div>
          <h1 tabIndex={-1}>{entry.title}</h1>
          <div className="sb-sub">
            {entry.organization && <b>{entry.organization}</b>}
            {[entry.vehicle, entry.system].filter(Boolean).map((x) => <span key={x}> · {x}</span>)}
          </div>

          {stops.length > 0 && (
            <section className="sb-tour" aria-label={entry.tourTitle || 'Follow the flow'}>
              <div className="sb-tour-head">
                <h2>{entry.tourTitle || 'Follow the flow'}</h2>
                <small>{idx >= 0 ? `${idx + 1} of ${stops.length}` : `${stops.length} parts`}</small>
              </div>
              <p className="sb-tour-intro">Select a part to see it up close.</p>
              <ol className="sb-steps">
                {stops.map((s, i) => (
                  <li key={s.id || i}>
                    <button
                      className={i === idx ? 'active' : ''}
                      aria-current={i === idx}
                      onClick={() => setIdx(idx === i ? -1 : i)}
                    >
                      <span className="sb-step-num">{pad(i + 1)}</span>
                      <span className="sb-step-label">{s.label}</span>
                    </button>
                    {i === idx && <p className="sb-step-text">{s.text}</p>}
                  </li>
                ))}
              </ol>
              <div className="sb-stepper">
                <button onClick={() => setIdx(Math.max(-1, idx - 1))} disabled={idx < 0} aria-label="Previous part">‹</button>
                <span>{idx >= 0 ? stops[idx].label : 'Full sketch'}</span>
                <button onClick={() => setIdx(idx >= stops.length - 1 ? -1 : idx + 1)} aria-label={idx >= stops.length - 1 ? 'Return to full sketch' : 'Next part'}>›</button>
              </div>
            </section>
          )}

          <div className="sb-extras">
            {entry.reflection?.question && (
              <details className="sb-think">
                <summary>Something to think about</summary>
                <p>{entry.reflection.question}</p>
                <details><summary>Reveal answer</summary><p>{entry.reflection.answer}</p></details>
              </details>
            )}
            {entry.explanation && (
              <details><summary>How it works</summary><p>{entry.explanation}</p></details>
            )}
            {entry.asset?.transcript && (
              <details><summary>Diagram transcript</summary><p>{entry.asset.transcript}</p></details>
            )}
            {entry.sources?.length > 0 && (
              <details>
                <summary>Sources</summary>
                <ul className="sb-sources">
                  {entry.sources.map((s, i) => (
                    <li key={i}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a></li>
                  ))}
                </ul>
              </details>
            )}
            {entry.asset?.illustrationNote && <p className="sb-copyright">{entry.asset.illustrationNote}</p>}
          </div>

          <div className="sb-actions">
            <button className="sb-share" onClick={share}>{copied ? 'Link copied' : 'Share'}</button>
            {neighbors.prev && <button className="sb-nav" onClick={() => nav(`/explore/engineering-sketchbook/${neighbors.prev.slug}`)}>← #{pad(neighbors.prev.issueNumber)}</button>}
            {neighbors.next && <button className="sb-nav" onClick={() => nav(`/explore/engineering-sketchbook/${neighbors.next.slug}`)}>#{pad(neighbors.next.issueNumber)} →</button>}
          </div>
        </aside>
      </div>

      <style>{`
        .sb-detail { max-width: 1200px; margin: 0 auto; padding: 18px 18px 56px; color: #e6edf6; }
        .sb-detail-note { max-width: 680px; margin: 0 auto; padding: 56px 18px; color: rgba(255,255,255,.8); text-align: center; }
        .sb-err { color: #fca5a5; }
        .sb-backlink, .sb-crumbs button { background: none; border: none; color: ${ACCENT}; cursor: pointer; font-size: 14px; }
        .sb-crumbs { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
        .sb-issue { font-family: ui-monospace, monospace; color: rgba(255,255,255,.6); }
        .sb-layout { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(340px, 1fr); gap: clamp(20px, 3vw, 44px); align-items: start; }
        .sb-art { position: relative; }
        .sb-canvas { position: relative; width: 100%; aspect-ratio: 4 / 5; background: #f4f1ea; border-radius: 14px; overflow: hidden; touch-action: none; cursor: grab; border: 1px solid rgba(255,255,255,.08); }
        .sb-canvas:focus-visible { outline: 3px solid ${ACCENT}; outline-offset: 2px; }
        .sb-canvas img { position: absolute; top: 0; left: 0; transform-origin: 0 0; user-select: none; -webkit-user-drag: none; }
        .sb-canvas-empty { position: absolute; inset: 0; display: grid; place-items: center; color: #555; }
        .sb-tools { display: flex; gap: 8px; align-items: center; margin-top: 10px; flex-wrap: wrap; }
        .sb-tools button, .sb-zoomgroup button { background: rgba(8,12,24,.7); border: 1px solid rgba(245,158,11,.3); color: #e6edf6; border-radius: 8px; padding: 8px 12px; min-height: 40px; min-width: 40px; cursor: pointer; }
        .sb-zoomgroup { display: flex; align-items: center; gap: 6px; }
        .sb-zoomgroup output { min-width: 52px; text-align: center; font-variant-numeric: tabular-nums; }
        .sb-info h1 { font-size: clamp(26px, 3.6vw, 40px); margin: 8px 0; }
        .sb-kicker { font-size: 12px; letter-spacing: .2em; color: ${ACCENT}; font-family: ui-monospace, monospace; }
        .sb-sub { color: #cbd5e1; margin-bottom: 8px; }
        .sb-tour { margin: 18px 0; border-top: 1px solid rgba(255,255,255,.1); padding-top: 14px; }
        .sb-tour-head { display: flex; justify-content: space-between; align-items: baseline; }
        .sb-tour-head h2 { font-size: 20px; }
        .sb-tour-head small { color: rgba(255,255,255,.55); }
        .sb-tour-intro { color: rgba(255,255,255,.6); font-size: 13px; margin: 4px 0 10px; }
        .sb-steps { list-style: none; padding: 0; margin: 0; }
        .sb-steps button { display: flex; gap: 10px; align-items: center; width: 100%; text-align: left; background: none; border: none; color: #e6edf6; padding: 10px 6px; min-height: 44px; cursor: pointer; border-radius: 8px; }
        .sb-steps button.active, .sb-steps button:hover { background: rgba(245,158,11,.12); }
        .sb-step-num { font-family: ui-monospace, monospace; color: ${ACCENT}; font-size: 13px; }
        .sb-step-label { font-weight: 600; }
        .sb-step-text { color: rgba(255,255,255,.8); padding: 0 6px 10px 36px; line-height: 1.5; }
        .sb-stepper { display: none; align-items: center; justify-content: space-between; gap: 10px; margin-top: 8px; }
        .sb-stepper button { background: rgba(8,12,24,.7); border: 1px solid rgba(245,158,11,.3); color: #e6edf6; border-radius: 8px; min-width: 48px; min-height: 44px; font-size: 20px; cursor: pointer; }
        .sb-stepper span { flex: 1; text-align: center; font-weight: 600; }
        .sb-extras { margin: 16px 0; }
        .sb-extras details { border-top: 1px solid rgba(255,255,255,.08); padding: 10px 0; }
        .sb-extras summary { cursor: pointer; font-weight: 600; }
        .sb-extras p { color: rgba(255,255,255,.8); line-height: 1.55; margin: 8px 0; }
        .sb-think summary { color: ${ACCENT}; }
        .sb-sources { padding-left: 18px; }
        .sb-sources a { color: ${ACCENT}; }
        .sb-copyright { font-size: 12px; color: rgba(255,255,255,.45); margin-top: 10px; }
        .sb-actions { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 14px; }
        .sb-share { background: rgba(245,158,11,.2); border: 1px solid rgba(245,158,11,.5); color: ${ACCENT}; border-radius: 8px; padding: 10px 16px; font-weight: 700; cursor: pointer; min-height: 44px; }
        .sb-nav { background: rgba(8,12,24,.7); border: 1px solid rgba(255,255,255,.15); color: #e6edf6; border-radius: 8px; padding: 10px 14px; cursor: pointer; min-height: 44px; }

        /* Full screen: viewer fills the window, notes hidden. */
        .sb-layout.is-expanded { display: block; }
        .sb-layout.is-expanded .sb-info { display: none; }
        .sb-art.expanded { position: fixed; inset: 0; z-index: 1000; background: #050b13; padding: 12px; display: flex; flex-direction: column; }
        .sb-art.expanded .sb-canvas { flex: 1; aspect-ratio: auto; border-radius: 0; }

        @media (max-width: 860px) {
          .sb-layout { grid-template-columns: 1fr; }
          .sb-steps { display: none; }
          .sb-stepper { display: flex; }
        }
        @media (prefers-reduced-motion: reduce) { .sb-canvas img { transition: none !important; } }
      `}</style>
    </div>
  )
}
