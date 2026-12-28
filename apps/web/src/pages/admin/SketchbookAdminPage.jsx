import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  getAllSketchesAdmin,
  createSketch,
  updateSketch,
  publishSketch,
  unpublishSketch,
  uploadSketchMedia,
  validateEntry,
  slugifySketch,
  SKETCHBOOK_CATEGORIES,
  ILLUSTRATION_TYPE_LABELS,
} from '@starkid/core'

const ACCENT = '#f59e0b'
const THUMB_MAX = 480
const FULL_MAX = 1600

// Downscale an uploaded image to a PNG data URL of a bounded width, preserving ratio.
function makeVariant(img, maxW) {
  const scale = Math.min(1, maxW / img.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.naturalWidth * scale)
  canvas.height = Math.round(img.naturalHeight * scale)
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

function emptyEntry() {
  return {
    slug: '',
    issueNumber: '',
    title: '',
    organization: '',
    vehicle: '',
    system: '',
    category: 'Propulsion',
    illustrationType: 'principle',
    tags: [],
    summary: '',
    explanation: '',
    asset: { width: 0, height: 0, alt: '', transcript: '', illustrationNote: '', media: {} },
    tourTitle: 'Follow the flow',
    stops: [],
    reflection: null,
    sources: [],
    status: 'draft',
  }
}

export default function SketchbookAdminPage() {
  const { slug } = useParams()
  const nav = useNavigate()
  const [opsKey, setOpsKey] = useState(() => (typeof window !== 'undefined' ? sessionStorage.getItem('ops_session') || '' : ''))
  const [entries, setEntries] = useState([])
  const [draft, setDraft] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [armed, setArmed] = useState(-1) // stop index armed for rect drawing
  const [previewWidth, setPreviewWidth] = useState('desktop')
  const imgWrapRef = useRef(null)

  const fullUrl = draft?.asset?.media?.fullUrl || draft?.asset?.media?.thumbUrl || ''

  const load = async () => {
    setError('')
    try {
      const data = await getAllSketchesAdmin(opsKey)
      setEntries(data)
    } catch (e) {
      setError(`${e.message}. Admin actions require the serverless API + a valid ops key.`)
      setEntries([])
    }
  }

  useEffect(() => { if (opsKey) load() }, [opsKey])

  // Load the selected slug into the editor.
  useEffect(() => {
    if (!slug) { setDraft(null); return }
    const found = entries.find((e) => e.slug === slug)
    if (found) setDraft(JSON.parse(JSON.stringify(found)))
  }, [slug, entries])

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const setAsset = (patch) => setDraft((d) => ({ ...d, asset: { ...d.asset, ...patch } }))

  // Only storage paths belong in a persisted entry; the signed/base64 URLs held in
  // draft.asset.media are transient (minted on read), so never send them to the API.
  const stripMedia = (entry) => ({
    ...entry,
    asset: {
      ...entry.asset,
      media: {
        ...(entry.asset?.media?.thumbPath ? { thumbPath: entry.asset.media.thumbPath } : {}),
        ...(entry.asset?.media?.fullPath ? { fullPath: entry.asset.media.fullPath } : {}),
      },
    },
  })

  const saveKey = () => { sessionStorage.setItem('ops_session', opsKey); load() }

  const newEntry = () => { setDraft(emptyEntry()); nav('/admin/sketchbook'); setMessage(''); setError('') }

  const onFile = (e) => {
    const file = e.target.files?.[0]
    if (!file || !draft) return
    const img = new Image()
    img.onload = async () => {
      setBusy(true); setError(''); setMessage('')
      try {
        const thumbBase64 = makeVariant(img, THUMB_MAX)
        const fullBase64 = makeVariant(img, FULL_MAX)
        const useSlug = draft.slug || slugifySketch(draft.title) || `sketch-${Date.now()}`
        const media = await uploadSketchMedia({ slug: useSlug, thumbBase64, fullBase64 }, opsKey)
        setDraft((d) => ({
          ...d,
          slug: d.slug || useSlug,
          asset: {
            ...d.asset,
            width: img.naturalWidth,
            height: img.naturalHeight,
            media: { ...media, thumbUrl: thumbBase64, fullUrl: fullBase64 },
          },
        }))
        setMessage('Image uploaded. If this replaces earlier art, re-check every focus rectangle.')
      } catch (err) {
        setError(err.message)
      } finally {
        setBusy(false)
        URL.revokeObjectURL(img.src)
      }
    }
    img.src = URL.createObjectURL(file)
  }

  // Focus-rect drawing: drag across the fit-to-page image to set the armed stop's rect.
  const onRectDraw = (e) => {
    if (armed < 0 || !imgWrapRef.current) return
    const start = imgWrapRef.current.getBoundingClientRect()
    const unit = (v) => Math.max(0, Math.min(1, v)) // keep normalized coords inside the sheet
    const x0 = unit((e.clientX - start.left) / start.width)
    const y0 = unit((e.clientY - start.top) / start.height)
    const move = (ev) => {
      const x1 = unit((ev.clientX - start.left) / start.width)
      const y1 = unit((ev.clientY - start.top) / start.height)
      const rect = [
        Math.min(x0, x1),
        Math.min(y0, y1),
        Math.abs(x1 - x0),
        Math.abs(y1 - y0),
      ]
      setDraft((d) => {
        const stops = [...d.stops]
        stops[armed] = { ...stops[armed], rect }
        return { ...d, stops }
      })
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const addStop = () => set({ stops: [...draft.stops, { id: `stop-${draft.stops.length + 1}`, label: '', text: '', rect: [0.4, 0.4, 0.2, 0.2] }] })
  const updateStop = (i, patch) => set({ stops: draft.stops.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) })
  const removeStop = (i) => set({ stops: draft.stops.filter((_, idx) => idx !== i) })

  const addSource = () => set({ sources: [...(draft.sources || []), { label: '', url: '' }] })
  const updateSource = (i, patch) => set({ sources: draft.sources.map((s, idx) => (idx === i ? { ...s, ...patch } : s)) })
  const removeSource = (i) => set({ sources: draft.sources.filter((_, idx) => idx !== i) })

  const normalized = useMemo(() => (draft ? { ...draft, issueNumber: Number(draft.issueNumber) } : null), [draft])
  const draftErrors = normalized ? validateEntry(normalized) : []
  const publishErrors = normalized ? validateEntry(normalized, { forPublish: true }) : []

  const save = async () => {
    if (!normalized) return
    setBusy(true); setError(''); setMessage('')
    try {
      // Identity is the route slug we're editing, not the (possibly renamed) draft
      // slug — otherwise renaming the slug would create a duplicate instead of updating.
      const editing = Boolean(slug) && entries.some((e) => e.slug === slug)
      const saved = editing
        ? await updateSketch(slug, stripMedia(normalized), opsKey)
        : await createSketch(stripMedia(normalized), opsKey)
      setMessage('Saved as draft.')
      await load()
      nav(`/admin/sketchbook/${saved.slug}`)
    } catch (e) {
      setError(e.message)
    } finally { setBusy(false) }
  }

  const doPublish = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      const saved = await updateSketch(slug || normalized.slug, stripMedia(normalized), opsKey) // persist latest edits first
      await publishSketch(saved.slug, opsKey)
      setMessage('Published. Both apps will show it on next fetch.')
      await load()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const doUnpublish = async () => {
    setBusy(true); setError(''); setMessage('')
    try {
      await unpublishSketch(normalized.slug, opsKey)
      setMessage('Unpublished. It is now a draft and hidden from readers.')
      await load()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="sba">
      <header className="sba-head">
        <h1>Sketchbook admin</h1>
        <div className="sba-key">
          <input type="password" placeholder="Ops key" value={opsKey} onChange={(e) => setOpsKey(e.target.value)} aria-label="Ops key" />
          <button onClick={saveKey}>Use key</button>
        </div>
      </header>

      {error && <p className="sba-error">{error}</p>}
      {message && <p className="sba-msg">{message}</p>}

      <div className="sba-body">
        <aside className="sba-list">
          <button className="sba-new" onClick={newEntry}>+ New sketch</button>
          {entries.map((e) => (
            <button key={e.slug} className={`sba-item${e.slug === slug ? ' active' : ''}`} onClick={() => nav(`/admin/sketchbook/${e.slug}`)}>
              <span>#{String(e.issueNumber).padStart(2, '0')} {e.title || '(untitled)'}</span>
              <span className={`sba-badge ${e.status}`}>{e.status}</span>
            </button>
          ))}
          {entries.length === 0 && <p className="sba-empty">No sketches yet.</p>}
        </aside>

        {draft ? (
          <main className="sba-editor">
            <div className="sba-grid2">
              <label>Slug<input value={draft.slug} onChange={(e) => set({ slug: slugifySketch(e.target.value) })} /></label>
              <label>Issue #<input type="number" value={draft.issueNumber} onChange={(e) => set({ issueNumber: e.target.value })} /></label>
            </div>
            <label>Title<input value={draft.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <div className="sba-grid2">
              <label>Organization<input value={draft.organization} onChange={(e) => set({ organization: e.target.value })} /></label>
              <label>Vehicle<input value={draft.vehicle} onChange={(e) => set({ vehicle: e.target.value })} /></label>
            </div>
            <div className="sba-grid2">
              <label>System<input value={draft.system} onChange={(e) => set({ system: e.target.value })} /></label>
              <label>Category
                <select value={draft.category} onChange={(e) => set({ category: e.target.value })}>
                  {SKETCHBOOK_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <div className="sba-grid2">
              <label>Illustration type
                <select value={draft.illustrationType} onChange={(e) => set({ illustrationType: e.target.value })}>
                  {Object.entries(ILLUSTRATION_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label>Tags (comma separated)<input value={(draft.tags || []).join(', ')} onChange={(e) => set({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} /></label>
            </div>
            <label>Summary (one-sentence hook)<textarea value={draft.summary} onChange={(e) => set({ summary: e.target.value })} /></label>
            <label>Explanation<textarea value={draft.explanation} onChange={(e) => set({ explanation: e.target.value })} /></label>
            <label>Alt text<textarea value={draft.asset.alt} onChange={(e) => setAsset({ alt: e.target.value })} /></label>
            <label>Diagram transcript<textarea value={draft.asset.transcript} onChange={(e) => setAsset({ transcript: e.target.value })} /></label>
            <label>Illustration note<input value={draft.asset.illustrationNote} onChange={(e) => setAsset({ illustrationNote: e.target.value })} /></label>

            <fieldset className="sba-fs">
              <legend>Artwork</legend>
              <input type="file" accept="image/png,image/jpeg" onChange={onFile} disabled={busy} />
              {draft.asset.width > 0 && <span className="sba-dim">{draft.asset.width} × {draft.asset.height}px</span>}
            </fieldset>

            <fieldset className="sba-fs">
              <legend>Focus tour ({draft.stops.length})</legend>
              <p className="sba-hint">Arm a part, then drag a rectangle on the drawing to set its region. Coordinates are stored normalized.</p>
              <div className="sba-preview-tools">
                <button type="button" onClick={() => setPreviewWidth(previewWidth === 'desktop' ? 'phone' : 'desktop')}>Preview: {previewWidth}</button>
              </div>
              <div className={`sba-preview ${previewWidth}`}>
                {fullUrl ? (
                  <div className="sba-img-wrap" ref={imgWrapRef} onPointerDown={onRectDraw} style={{ cursor: armed >= 0 ? 'crosshair' : 'default' }}>
                    <img src={fullUrl} alt="" draggable={false} />
                    {draft.stops.map((s, i) => s.rect && (
                      <div key={i} className={`sba-rect${i === armed ? ' armed' : ''}`} style={{ left: `${s.rect[0] * 100}%`, top: `${s.rect[1] * 100}%`, width: `${s.rect[2] * 100}%`, height: `${s.rect[3] * 100}%` }}>
                        <span>{String(i + 1).padStart(2, '0')}</span>
                      </div>
                    ))}
                  </div>
                ) : <p className="sba-hint">Upload artwork to place focus regions.</p>}
              </div>
              {draft.stops.map((s, i) => (
                <div key={i} className="sba-stop">
                  <button type="button" className={`sba-arm${i === armed ? ' on' : ''}`} onClick={() => setArmed(armed === i ? -1 : i)}>{i === armed ? 'Drawing…' : 'Draw rect'}</button>
                  <input placeholder="Label" value={s.label} onChange={(e) => updateStop(i, { label: e.target.value })} />
                  <input placeholder="Explanation" value={s.text} onChange={(e) => updateStop(i, { text: e.target.value })} />
                  <button type="button" className="sba-del" onClick={() => removeStop(i)}>×</button>
                </div>
              ))}
              <button type="button" onClick={addStop}>+ Add part</button>
            </fieldset>

            <fieldset className="sba-fs">
              <legend>Reflection (optional)</legend>
              <input placeholder="Question" value={draft.reflection?.question || ''} onChange={(e) => set({ reflection: { ...(draft.reflection || {}), question: e.target.value } })} />
              <input placeholder="Answer" value={draft.reflection?.answer || ''} onChange={(e) => set({ reflection: { ...(draft.reflection || {}), answer: e.target.value } })} />
            </fieldset>

            <fieldset className="sba-fs">
              <legend>Sources</legend>
              {(draft.sources || []).map((s, i) => (
                <div key={i} className="sba-stop">
                  <input placeholder="Label" value={s.label} onChange={(e) => updateSource(i, { label: e.target.value })} />
                  <input placeholder="https://…" value={s.url} onChange={(e) => updateSource(i, { url: e.target.value })} />
                  <button type="button" className="sba-del" onClick={() => removeSource(i)}>×</button>
                </div>
              ))}
              <button type="button" onClick={addSource}>+ Add source</button>
            </fieldset>

            {draftErrors.length > 0 && <ul className="sba-errs">{draftErrors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
            {draft.status === 'draft' && publishErrors.length > 0 && (
              <details className="sba-pub-errs"><summary>{publishErrors.length} item(s) to resolve before publishing</summary><ul>{publishErrors.map((e, i) => <li key={i}>{e}</li>)}</ul></details>
            )}

            <div className="sba-actions">
              <button className="sba-primary" onClick={save} disabled={busy || draftErrors.length > 0}>Save draft</button>
              {draft.status === 'draft'
                ? <button className="sba-publish" onClick={doPublish} disabled={busy || publishErrors.length > 0}>Publish</button>
                : <button className="sba-unpublish" onClick={doUnpublish} disabled={busy}>Unpublish</button>}
              {draft.status === 'published' && <a className="sba-view" href={`/explore/engineering-sketchbook/${draft.slug}`} target="_blank" rel="noreferrer">View live ↗</a>}
            </div>
          </main>
        ) : (
          <main className="sba-editor"><p className="sba-hint">Select a sketch or create a new one.</p></main>
        )}
      </div>

      <style>{`
        .sba { max-width: 1200px; margin: 0 auto; padding: 20px 18px 56px; color: #e6edf6; }
        .sba-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
        .sba-key { display: flex; gap: 8px; }
        .sba-key input, .sba input, .sba textarea, .sba select { background: rgba(8,12,24,.7); border: 1px solid rgba(245,158,11,.3); color: #e6edf6; border-radius: 8px; padding: 8px 10px; font: inherit; }
        .sba button { background: rgba(245,158,11,.16); border: 1px solid rgba(245,158,11,.4); color: ${ACCENT}; border-radius: 8px; padding: 8px 12px; cursor: pointer; min-height: 38px; }
        .sba-error { color: #fca5a5; } .sba-msg { color: #86efac; }
        .sba-body { display: grid; grid-template-columns: 260px 1fr; gap: 20px; margin-top: 16px; }
        .sba-list { display: flex; flex-direction: column; gap: 6px; }
        .sba-item { display: flex; justify-content: space-between; gap: 8px; text-align: left; }
        .sba-item.active { border-color: ${ACCENT}; }
        .sba-badge { font-size: 10px; text-transform: uppercase; padding: 1px 6px; border-radius: 4px; }
        .sba-badge.draft { background: rgba(148,163,184,.2); color: #cbd5e1; }
        .sba-badge.published { background: rgba(34,197,94,.2); color: #86efac; }
        .sba-editor { display: flex; flex-direction: column; gap: 12px; }
        .sba-editor label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: rgba(255,255,255,.7); }
        .sba-editor textarea { min-height: 64px; }
        .sba-grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .sba-fs { border: 1px solid rgba(255,255,255,.12); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
        .sba-fs legend { padding: 0 6px; color: ${ACCENT}; font-size: 13px; }
        .sba-hint { font-size: 12px; color: rgba(255,255,255,.55); }
        .sba-preview { background: #f4f1ea; border-radius: 8px; overflow: hidden; margin: 0 auto; }
        .sba-preview.desktop { width: 100%; } .sba-preview.phone { width: 320px; }
        .sba-img-wrap { position: relative; width: 100%; }
        .sba-img-wrap img { width: 100%; display: block; user-select: none; }
        .sba-rect { position: absolute; border: 2px solid ${ACCENT}; background: rgba(245,158,11,.12); }
        .sba-rect.armed { border-color: #22d3ee; }
        .sba-rect span { position: absolute; top: -2px; left: -2px; background: ${ACCENT}; color: #111; font-size: 10px; padding: 0 4px; font-family: ui-monospace, monospace; }
        .sba-stop { display: grid; grid-template-columns: auto 1fr 2fr auto; gap: 8px; align-items: center; }
        .sba-arm.on { background: rgba(34,211,238,.2); border-color: #22d3ee; color: #22d3ee; }
        .sba-del { color: #fca5a5; border-color: rgba(252,165,165,.4); }
        .sba-dim { font-size: 12px; color: rgba(255,255,255,.6); }
        .sba-errs { color: #fca5a5; font-size: 13px; }
        .sba-pub-errs { color: rgba(255,255,255,.7); font-size: 13px; }
        .sba-actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
        .sba-primary { background: rgba(34,211,238,.18) !important; border-color: rgba(34,211,238,.5) !important; color: #22d3ee !important; }
        .sba-publish { background: rgba(34,197,94,.2) !important; border-color: rgba(34,197,94,.5) !important; color: #86efac !important; }
        .sba-view { color: ${ACCENT}; align-self: center; }
        @media (max-width: 820px) { .sba-body { grid-template-columns: 1fr; } .sba-grid2 { grid-template-columns: 1fr; } }
      `}</style>
    </div>
  )
}
