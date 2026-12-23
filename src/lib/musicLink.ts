/**
 * `music:` links in notes: `music:Eden` plays a track, `music:Eden@1:32` drops
 * the needle there, so a note can cite a bar. Pure: used by the reader, the
 * prompt and the content tests.
 */

const MOMENT = /@(?:(?:(\d+):)?(\d+):(\d{2})|(\d+)s?)$/

/** Split "Eden@1:32" (or "@92", "@1:02:03") into the name and the second; `at` is null with no moment. */
export function splitMoment(text: string): { name: string; at: number | null } {
  const m = MOMENT.exec(text.trim())
  if (!m) return { name: text.trim(), at: null }
  const at = m[4] !== undefined ? Number(m[4]) : Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3])
  return { name: text.trim().slice(0, m.index).trim(), at }
}

/** The parts of a `music:` href, or null for any other link. */
export function parseMusicHref(href: string | null | undefined): { name: string; at: number | null } | null {
  if (!href || !/^music:/i.test(href)) return null
  let rest = href.slice(6)
  try { rest = decodeURIComponent(rest) } catch { /* a stray % in the title: take it as written */ }
  return splitMoment(rest)
}

const bare = (title: string) => title.toLowerCase().replace(/\s*[([].*$/, "").trim()

/**
 * The track a link names, or -1. Its full title wins, then its slug
 * (`six-million-ways-to-die`), then its title without the bracketed part, if
 * only one track has it: "Sweden" is "Sweden [C418 Ahh Mix]".
 */
export function findTrack(tracks: readonly { title: string; slug?: string }[], name: string): number {
  const q = name.toLowerCase()
  if (!q) return -1
  const exact = tracks.findIndex((t) => t.title.toLowerCase() === q)
  if (exact !== -1) return exact
  const slug = tracks.findIndex((t) => t.slug?.toLowerCase().replace(/^music\//, "") === q)
  if (slug !== -1) return slug
  const near = tracks.flatMap((t, i) => (bare(t.title) === q ? [i] : []))
  return near.length === 1 ? near[0] : -1
}

/** 92 → "1:32" */
export function formatMoment(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const mmss = `${Math.floor(s / 60) % 60}:${String(s % 60).padStart(2, "0")}`
  return s < 3600 ? mmss : `${Math.floor(s / 3600)}:${mmss.padStart(5, "0")}`
}
