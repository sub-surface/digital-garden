/**
 * Found in a drawer: one old note, brought back to the desk for the day.
 *
 * "Old" is a note dated at least DRAWER_AGE_DAYS before today, or one with no
 * date at all (those predate the date field, so they are the oldest). The
 * choice is seeded by the day, so everyone sees the same note all day and a
 * new one tomorrow. Shared by the `<Drawer />` island (under the desk, see
 * deskBlock) and `desk drawer`.
 *
 * Pure: takes the content index's entries and a landability test, no store.
 */

export const DRAWER_AGE_DAYS = 90

export interface DrawerNote {
  slug: string
  title: string
  tags?: string[]
  date?: string
  description?: string
  excerpt?: string
  type?: string
  system?: boolean
  private?: boolean
  draft?: boolean
}

const SKIP_TYPES = new Set(["book", "movie", "music", "chatter", "philosopher"])
const SKIP_SLUGS = new Set(["index", "desk", "recent", "tags", "folder", "inbox", "sandbox"])

/** A small stable hash of a string (FNV-1a). */
function hash(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/** A note's date as YYYY-MM-DD (the index holds whatever the build wrote), or null. */
export function noteDay(date: string | undefined): string | null {
  if (!date) return null
  if (/^\d{4}-\d{2}-\d{2}/.test(date)) return date.slice(0, 10)
  const d = new Date(date)
  if (isNaN(d.getTime())) return null
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** The drawer's contents: real notes, old or undated, in a stable order. */
export function drawerNotes(
  notes: Iterable<DrawerNote>,
  todayIso: string,
  landable: (slug: string) => boolean = () => true,
): DrawerNote[] {
  const cutoff = new Date(Date.parse(`${todayIso}T00:00:00Z`) - DRAWER_AGE_DAYS * 864e5).toISOString().slice(0, 10)
  const out: DrawerNote[] = []
  for (const n of notes) {
    const slug = n.slug.toLowerCase()
    if (n.system || n.private || n.draft || !landable(n.slug)) continue
    if (SKIP_SLUGS.has(slug) || slug.startsWith("wiki/") || slug.startsWith("music/")) continue
    if ((n.type && SKIP_TYPES.has(n.type)) || n.tags?.includes("meta")) continue
    const day = noteDay(n.date)
    if (n.date && (!day || day > cutoff)) continue
    out.push(n)
  }
  return out.sort((a, b) => a.slug.localeCompare(b.slug))
}

/** Today's note from the drawer (a higher `turn` rummages further), or null if it's empty. */
export function drawerPick(
  notes: Iterable<DrawerNote>,
  todayIso: string,
  turn = 0,
  landable?: (slug: string) => boolean,
): DrawerNote | null {
  const pool = drawerNotes(notes, todayIso, landable)
  if (!pool.length) return null
  return pool[hash(`${todayIso}#${turn}`) % pool.length]
}

/** Where the note was found: "March 2024", or "undated". */
export function drawerWhen(note: DrawerNote): string {
  const day = noteDay(note.date)
  if (!day) return "undated"
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
}

/** One line about the note: its description, else the start of its first paragraph. */
export function drawerBlurb(note: DrawerNote, max = 160): string {
  const text = (note.description || note.excerpt || "").replace(/\s+/g, " ").trim()
  if (text.length <= max) return text
  return `${text.slice(0, max).replace(/\s+\S*$/, "")}…`
}
