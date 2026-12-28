// api/sketchbook/[slug].js
// GET   -> a single PUBLISHED entry (public); 404 for drafts/unknown.
//          GET ?admin=1 -> the entry incl. drafts (ops), for admin preview.
// PATCH -> update fields, or { action: 'publish' | 'unpublish' } (ops).

import { getEntry, parseBody, requireOps, setCors, updateEntry } from './_store.js'

export default async function handler(req, res) {
  setCors(res, 'GET, PATCH, OPTIONS')

  if (req.method === 'OPTIONS') {
    res.status(200).end()
    return
  }

  const slug = req.query?.slug
  if (!slug) {
    res.status(400).json({ error: 'Missing slug' })
    return
  }

  try {
    if (req.method === 'GET') {
      const wantsAdmin = req.query?.admin === '1' || req.query?.admin === 'true'
      if (wantsAdmin && !requireOps(req, res)) return
      const entry = await getEntry(slug, { includeDrafts: wantsAdmin })
      if (!entry) {
        res.status(404).json({ error: 'Not found' })
        return
      }
      res.status(200).json({ entry })
      return
    }

    if (req.method === 'PATCH') {
      if (!requireOps(req, res)) return
      const body = parseBody(req)
      const entry = await updateEntry(slug, body)
      res.status(200).json({ entry })
      return
    }

    res.status(405).json({ error: 'Method not allowed' })
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Sketchbook API failed' })
  }
}
