import { NoteMeta } from "./types"
import { buildSlugResolver, ogCardName, ogCardFiles, prerenderFileName, slugFromPathname as sharedSlugFromPathname, type SlugResolver } from "../lib/slug"
import { escapeAttr, escapeHtml } from "../lib/escape"
import { OG_HEIGHT, OG_PLATE_HEIGHT, isPlateCard } from "../lib/og"

// In-memory cache — survives for the lifetime of the Worker instance.
// The resolver (lowercase + basename maps) is built once alongside it so
// per-request lookups are O(1) instead of scanning every index key.
let contentIndexCache: Record<string, NoteMeta> | null = null
let resolverCache: SlugResolver | null = null
const prerenderCache = new Map<string, string>()
// Card filenames present in public/og (written by scripts/og-gen.ts). null =
// not loaded / unavailable, in which case we keep the pre-manifest behaviour.
let ogManifestCache: Set<string> | null = null

export async function getOgManifest(assetsFetcher: any): Promise<Set<string> | null> {
  if (!assetsFetcher) return null
  if (ogManifestCache) return ogManifestCache
  try {
    const res = await assetsFetcher.fetch("https://assets.internal/og/manifest.json")
    if (res.ok) ogManifestCache = new Set(await res.json() as string[])
  } catch (e) {
    console.error("og manifest fetch failed (falling back to raw images):", e)
  }
  return ogManifestCache
}

/**
 * Absolute URL for a frontmatter image. Frontmatter uses "Media/x.jpg", bare
 * filenames, "/content/Media/x.jpg" or full URLs; the old `${origin}${thumbnail}`
 * glued "Media/x.jpg" straight onto the origin ("https://subsurfaces.netMedia/…").
 */
export function absoluteMediaUrl(src: string, origin: string): string {
  if (/^https?:\/\//i.test(src)) return src
  if (src.startsWith("/")) return `${origin}${src}`
  const file = src.replace(/^(content\/)?Media\//i, "")
  return `${origin}/content/Media/${file.split("/").map(encodeURIComponent).join("/")}`
}

export async function getContentIndex(assetsFetcher: any): Promise<Record<string, NoteMeta>> {
  if (!assetsFetcher) return {};
  if (contentIndexCache) return contentIndexCache
  try {
    const res = await assetsFetcher.fetch("https://assets.internal/content-index.json")
    if (res.ok) {
      contentIndexCache = await res.json()
      resolverCache = buildSlugResolver(Object.keys(contentIndexCache!))
    } else {
      console.error(`content-index fetch non-ok (${res.status}) — OG meta will be skipped`)
    }
  } catch (e) {
    console.error("content-index fetch failed (OG meta will be skipped):", e)
  }
  return contentIndexCache ?? {}
}

// Look up a chatter page image by username (case-insensitive match on frontmatter `username`)
export function chatterImageForUsername(index: Record<string, NoteMeta>, username: string): string | null {
  const lower = username.toLowerCase()
  for (const meta of Object.values(index)) {
    if (meta.username?.toLowerCase() === lower && meta.image) {
      return meta.image
    }
  }
  return null
}

export const slugFromPathname = sharedSlugFromPathname

/**
 * Resolve a request slug to its *canonical* index key (the casing prebuild wrote),
 * or null. Callers need the key itself — not just the metadata — because static
 * asset paths derived from it (OG cards) are case-SENSITIVE on CF even though
 * routes are case-insensitive at runtime. See ROADMAP §28.16 / CLAUDE.md gotcha #8.
 */
export function resolveSlugCaseInsensitive(index: Record<string, NoteMeta>, slug: string): string | null {
  if (index[slug]) return slug
  // Fast path via the cached resolver; fall back to a scan when the index was
  // passed in without going through getContentIndex (tests, cold errors).
  if (resolverCache && index === contentIndexCache) {
    return resolverCache.resolve(slug)
  }
  const lower = slug.toLowerCase()
  return Object.keys(index).find(k => k.toLowerCase() === lower) ?? null
}

export function resolveMetaCaseInsensitive(index: Record<string, NoteMeta>, slug: string): NoteMeta | null {
  const key = resolveSlugCaseInsensitive(index, slug)
  return key ? index[key] : null
}

export function injectMetaTags(html: string, meta: NoteMeta, slug: string, origin: string, ogCards: Set<string> | null = null): string {
  const isWiki = origin.includes("wiki.subsurfaces.net")
  const siteName = isWiki ? "Philchat Wiki" : "Sub-Surface Territories"
  const title = meta.title ? `${meta.title} — ${siteName}` : siteName
  const rawDesc = meta.description ?? meta.excerpt ?? "A digital garden."
  const description = rawDesc
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[(\^[^\]]+)\]/g, "")
    .replace(/\\([\[\]])/g, "$1")
    .replace(/[*_`~]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
  const thumbnail = meta.image || meta.cover || meta.poster
  // Prefer the generated card (it composes the header image with the title):
  // photo cards are .jpg, typographic ones .png. Fall back to the raw image, then
  // to the .png path (pre-manifest behaviour).
  const listedCard = ogCards ? ogCardFiles(slug).find((f) => ogCards.has(f)) : undefined
  const ogCard = listedCard ?? ogCardName(slug)
  const hasCard = ogCards ? Boolean(listedCard) : !thumbnail
  const ogImage = hasCard
    ? `${origin}/og/${ogCard}`
    : thumbnail
      ? absoluteMediaUrl(thumbnail, origin)
      : `${origin}/og/${ogCard}`
  const canonical = `${origin}/${slug === "index" ? "" : slug}`

  const tags = [
    `<meta name="description" content="${escapeAttr(description)}" />`,
    `<meta property="og:title" content="${escapeAttr(title)}" />`,
    `<meta property="og:description" content="${escapeAttr(description)}" />`,
    `<meta property="og:image" content="${escapeAttr(ogImage)}" />`,
    ...(hasCard ? [
      `<meta property="og:image:width" content="1200" />`,
      `<meta property="og:image:height" content="${listedCard?.endsWith(".jpg") && isPlateCard(slug, meta) ? OG_PLATE_HEIGHT : OG_HEIGHT}" />`,
    ] : []),
    `<meta property="og:image:alt" content="${escapeAttr(meta.title ?? siteName)}" />`,
    `<meta property="og:url" content="${escapeAttr(canonical)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeAttr(title)}" />`,
    `<meta name="twitter:description" content="${escapeAttr(description)}" />`,
    `<meta name="twitter:image" content="${escapeAttr(ogImage)}" />`,
    `<title>${escapeHtml(title)}</title>`,
  ].join("\n    ")

  // Replace the static <title> and inject before </head>. Function replacers on
  // purpose: a string replacement interprets `$&`, `$'`, `$$` inside note text.
  return html
    .replace(/<title>[^<]*<\/title>/, "")
    .replace("</head>", () => `    ${tags}\n  </head>`)
}

/**
 * Retrieve pre-rendered HTML fragment for a given slug, caching hot notes in memory.
 */
export async function getPrerenderFragment(assetsFetcher: any, slug: string): Promise<string | null> {
  if (!assetsFetcher || !slug) return null
  if (prerenderCache.has(slug)) return prerenderCache.get(slug)!

  try {
    const filename = prerenderFileName(slug)
    const res = await assetsFetcher.fetch(`https://assets.internal/prerender/${filename}`)
    if (res.ok) {
      const fragment = await res.text()
      // A page with no fragment isn't a 404: the assets answer with index.html
      // (the SPA fallback), which must not be nested inside itself.
      if (!fragment.startsWith('<div id="prerender-root"')) return null
      // Bound cache size to prevent memory exhaustion in long-lived Worker isolates
      if (prerenderCache.size > 120) {
        const firstKey = prerenderCache.keys().next().value
        if (firstKey) prerenderCache.delete(firstKey)
      }
      prerenderCache.set(slug, fragment)
      return fragment
    }
  } catch (e) {
    // Non-fatal: pre-rendered HTML will be skipped and client SPA will render
  }
  return null
}

/**
 * Inject pre-rendered static HTML fragment directly into <div id="root"></div>.
 */
export function injectPrerender(html: string, prerenderFragment: string | null): string {
  if (!prerenderFragment) return html
  return html.replace('<div id="root"></div>', () => `<div id="root">${prerenderFragment}</div>`)
}
