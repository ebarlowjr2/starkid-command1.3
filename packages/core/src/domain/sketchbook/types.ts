// Engineering Sketchbook — shared types.
// A sketchbook entry is a hand-drawn engineering schematic explored part-by-part.

export type SketchbookCategory =
  | 'Propulsion'
  | 'Flight & Landing'
  | 'Power & Thermal'
  | 'Robotics'
  | 'Life Support'
  | 'Space Structures'

export const SKETCHBOOK_CATEGORIES: SketchbookCategory[] = [
  'Propulsion',
  'Flight & Landing',
  'Power & Thermal',
  'Robotics',
  'Life Support',
  'Space Structures',
]

// How the drawing relates to reality. Kept separate from its subject.
export type IllustrationType = 'documented' | 'principle' | 'concept'

// Reader-facing label for each illustration type.
export const ILLUSTRATION_TYPE_LABELS: Record<IllustrationType, string> = {
  documented: 'Documented',
  principle: 'How it works',
  concept: 'What if?',
}

export const SKETCHBOOK_STATUSES = ['draft', 'published'] as const
export type SketchbookStatus = (typeof SKETCHBOOK_STATUSES)[number]

// [left, top, width, height] as fractions (0..1) of the uncropped source image,
// measured from the top-left corner.
export type FocusRect = [number, number, number, number]

export type SketchbookStop = {
  id: string
  label: string
  text: string
  rect: FocusRect
}

export type SketchbookSource = {
  label: string
  url: string
}

export type SketchbookReflection = {
  question: string
  answer: string
}

export type SketchbookMedia = {
  // Storage paths inside the private `sketchbook-media` bucket.
  thumbPath?: string
  fullPath?: string
  // Signed URLs minted by the API for published entries (never persisted).
  thumbUrl?: string
  fullUrl?: string
}

export type SketchbookAsset = {
  width: number
  height: number
  alt: string
  transcript?: string
  illustrationNote?: string
  media?: SketchbookMedia
}

export type SketchbookEntry = {
  id?: string
  slug: string
  issueNumber: number
  title: string
  organization?: string
  vehicle?: string
  system?: string
  category: SketchbookCategory | string
  illustrationType: IllustrationType
  tags: string[]
  summary?: string
  explanation?: string
  asset: SketchbookAsset
  tourTitle?: string
  stops: SketchbookStop[]
  reflection?: SketchbookReflection | null
  sources: SketchbookSource[]
  status: SketchbookStatus
  publishedAt?: string | null
  createdAt?: string
  updatedAt?: string
}

// A viewport/image transform produced by the focus + zoom math.
export type ViewTransform = {
  scale: number
  dx: number
  dy: number
}
