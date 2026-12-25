export interface NoteMetadata {
  slug: string
  title: string
  tags: string[]
  type?: "book" | "movie" | "music" | string
  /** Explicit layout override from frontmatter — see src/lib/layout.ts classifyLayout(). */
  layout?: string
  /** True only for synthesized system-page entries (games/tools with no content file). */
  system?: boolean
  date?: string
  description?: string
  growth?: "larval" | "becoming" | "actual"
  featured?: boolean
  private?: boolean
  draft?: boolean
  excerpt?: string      // first paragraph plain text, for hover previews
  readingTime?: number  // minutes, rounded up
  aliases?: string[]    // alternate slug names
  published?: boolean   // opt-in to RSS feed
  image?: string
  cover?: string
  poster?: string
  ogLayout?: "split" | "bleed"  // OG card layout for image notes (frontmatter `og-layout`)
  author?: string
  director?: string
  year?: number
  rating?: number
  status?: string
  username?: string
  links: string[]       // slugs this note links to
  backlinks: string[]   // slugs that link to this note
  folder?: string       // parent folder path
  contentPath?: string  // original relative path in public/content/ (preserves casing)
}

export interface ContentIndex {
  [slug: string]: NoteMetadata
}

export interface BrokenLinksManifest {
  total: number
  bySlug: Record<string, string[]>
}

export interface GraphData {
  nodes: { id: string; title: string; tags: string[]; x?: number; y?: number }[]
  links: { source: string; target: string }[]
}

export interface Track {
  title: string
  artist: string
  audio: string
  cover: string
  slug: string
  /** SoundCloud track id — dedupe key for the sync script */
  scId?: string
  /** SoundCloud permalink */
  scUrl?: string
  year?: number
  /** Length in seconds */
  duration?: number
  /** Beats per minute; null = measured, and it has no steady tempo (scripts/music-tempo.ts). */
  bpm?: number | null
}

export interface PanelCard {
  url: string
  slug: string
  title: string
  html: string
  depth: number
}
