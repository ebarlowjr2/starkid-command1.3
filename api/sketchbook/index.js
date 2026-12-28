// api/sketchbook/index.js
// GET  -> published entries (public).  GET ?admin=1 -> all entries incl. drafts (ops).
// POST -> create an entry (ops).

import { createEntry, listEntries, parseBody, requireOps, setCors } from './_store.js'

export default async function handler(req, res) {
  setCors(res, 'GET, POST, OPTIONS')

  if (req.method === 'OPTIONS') {
    res.status(200).end()
    return
  }

  try {
    if (req.method === 'GET') {
      const wantsAdmin = req.query?.admin === '1' || req.query?.admin === 'true'
      if (wantsAdmin) {
        if (!requireOps(req, res)) return
        const entries = await listEntries({ includeDrafts: true })
        res.status(200).json({ entries })
        return
      }
      const entries = await listEntries({ includeDrafts: false })
      res.status(200).json({ entries })
      return
    }

    if (req.method === 'POST') {
      if (!requireOps(req, res)) return
      const body = parseBody(req)
      const entry = await createEntry(body)
      res.status(201).json({ entry })
      return
    }

    res.status(405).json({ error: 'Method not allowed' })
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Sketchbook API failed' })
  }
}
