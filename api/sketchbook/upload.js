// api/sketchbook/upload.js
// POST (ops) -> store browser-generated media variants (base64 data URLs) in the
// private sketchbook-media bucket via the service role. Returns storage paths only;
// the browser never touches storage credentials, and nothing here is made public.

import { parseBody, requireOps, setCors, storeMedia } from './_store.js'

// Allow larger JSON bodies for the embedded image variants.
export const config = { api: { bodyParser: { sizeLimit: '12mb' } } }

export default async function handler(req, res) {
  setCors(res, 'POST, OPTIONS')

  if (req.method === 'OPTIONS') {
    res.status(200).end()
    return
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  if (!requireOps(req, res)) return

  try {
    const { slug, thumbBase64, fullBase64, contentType } = parseBody(req)
    if (!slug) {
      res.status(400).json({ error: 'slug is required' })
      return
    }
    if (!fullBase64 && !thumbBase64) {
      res.status(400).json({ error: 'At least one image variant is required' })
      return
    }
    const media = await storeMedia({ slug, thumbBase64, fullBase64, contentType })
    res.status(201).json({ media })
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'Upload failed' })
  }
}
