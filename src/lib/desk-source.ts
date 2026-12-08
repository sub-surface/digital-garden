/**
 * The Desk: what's on the owner's desk right now (making, reading,
 * listening...), shown on the homepage under "On the desk".
 *
 * The source of truth is one note, `content/desk.md`, editable in Obsidian
 * like anything else:
 *
 *   ---
 *   title: On the desk
 *   updated: 2026-11-11
 *   ---
 *
 *   An optional line or two from the owner.
 *
 *   **Making** · p(doom), rebuilt as four acts ([[10-11-26|more]]).
 *   **Reading** · *The Eye and the Index*.
 *
 * Each shelf is a `**Label** · text` line. Any note can show the desk by
 * putting `<Desk />` on a line of its own: the pipeline swaps it for the
 * desk's markdown before parsing (`expandDesk`, called by renderNoteHtml), so
 * links resolve and the homepage's first paint already has it.
 *
 * Edited three ways, all through this module: the `desk` prompt command (the
 * owner stages changes, then `desk publish` commits through the Worker,
 * src/worker/desk.ts), `npm run desk` on the laptop (scripts/desk.ts), or by
 * hand. Pure and dependency-free: the browser, the Worker and Node share it.
 */

export const DESK_SLUG = "desk"
/** Where the desk lives, relative to content/ (a fixed path, so reading it needs no content index). */
export const DESK_CONTENT_PATH = "desk.md"
export const DESK_REPO_PATH = `content/${DESK_CONTENT_PATH}`
/** Plenty for a handful of shelves; the Worker refuses anything larger. */
export const DESK_MAX_SOURCE = 20_000

export interface Shelf {
  label: string
  text: string
}

export interface Desk {
  /** The frontmatter block, `---` to `---` and its newline, kept verbatim apart from `updated`. */
  head: string
  updated: string | null
  /** Prose before the shelves: the owner's short line. */
  lead: string
  shelves: Shelf[]
  /** Anything after the shelves, kept as written. */
  tail: string
}

const SHELF = /^\*\*([^*\n]+?)\*\*\s+·\s+(.*?)\s*$/
const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n/
const UPDATED = /^updated:\s*["']?(\d{4}-\d{2}-\d{2})["']?\s*$/m

export function parseDesk(source: string): Desk {
  const text = source.replace(/\r\n/g, "\n")
  const fm = FRONTMATTER.exec(text)
  const head = fm ? fm[0] : ""
  const updated = UPDATED.exec(head)?.[1] ?? null
  const lines = text.slice(head.length).split("\n")
  const lead: string[] = []
  const tail: string[] = []
  const shelves: Shelf[] = []
  for (const line of lines) {
    const m = tail.length ? null : SHELF.exec(line)
    if (m) shelves.push({ label: m[1].trim(), text: m[2] })
    else if (!shelves.length) lead.push(line)
    else if (line.trim() || tail.length) tail.push(line)
  }
  return { head, updated, lead: lead.join("\n").trim(), shelves, tail: tail.join("\n").trim() }
}

export function serializeDesk(desk: Desk): string {
  let head = desk.head || "---\ntitle: On the desk\n---\n"
  if (desk.updated) {
    head = UPDATED.test(head)
      ? head.replace(UPDATED, `updated: ${desk.updated}`)
      : head.replace(/\n---\n$/, `\nupdated: ${desk.updated}\n---\n`)
  }
  // Markdown joins consecutive lines into one paragraph; two trailing spaces
  // make each shelf its own line (the homepage's look since before the Desk).
  const shelves = desk.shelves.map((s, i) => `**${s.label}** · ${s.text}${i < desk.shelves.length - 1 ? "  " : ""}`)
  const parts = [desk.lead, shelves.join("\n"), desk.tail].filter((p) => p.trim())
  return `${head}\n${parts.join("\n\n")}\n`
}

/** The shelf this label names, case-insensitively, or -1. */
export function shelfIndex(desk: Desk, label: string): number {
  const want = label.trim().toLowerCase()
  return desk.shelves.findIndex((s) => s.label.toLowerCase() === want)
}

/**
 * Put `text` on a shelf (a new shelf goes at the end), or clear it with
 * null. Returns a new desk dated `today`.
 */
export function setShelf(desk: Desk, label: string, text: string | null, today: string): Desk {
  const at = shelfIndex(desk, label)
  const shelves = desk.shelves.slice()
  if (text === null) {
    if (at >= 0) shelves.splice(at, 1)
  } else if (at >= 0) {
    shelves[at] = { label: shelves[at].label, text }
  } else {
    shelves.push({ label: label.trim().replace(/^\p{Ll}/u, (c) => c.toUpperCase()), text })
  }
  return { ...desk, shelves, updated: today }
}

export function setLead(desk: Desk, lead: string, today: string): Desk {
  return { ...desk, lead: lead.trim(), updated: today }
}

/** "2026-11-11" → "11 November 2026". */
export function longDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
}

/**
 * The markdown a `<Desk />` line becomes: the date, the note, the shelves,
 * then `<Drawer />` (the day's old note, src/lib/drawer.ts; an island because
 * it changes with the day, not the build).
 */
export function deskBlock(desk: Desk): string {
  const date = desk.updated ? `*Updated ${longDate(desk.updated)}*` : ""
  const shelves = desk.shelves.map((s, i) => `**${s.label}** · ${s.text}${i < desk.shelves.length - 1 ? "  " : ""}`)
  return [date, desk.lead, shelves.join("\n"), "<Drawer />", desk.tail].filter((p) => p.trim()).join("\n\n")
}

const DESK_LINE = /^[ \t]*<Desk\s*\/>[ \t]*$/m

/**
 * Swap a `<Desk />` line for the desk. When the desk can't be read the line
 * stays, and the island step reports it as an unknown component: a visible
 * red block in the page and a warning in the build log, never a quiet gap.
 */
export function expandDesk(source: string, readDesk: () => string | null): string {
  if (!DESK_LINE.test(source)) return source
  const desk = readDesk()
  if (desk === null) return source
  return source.replace(DESK_LINE, () => deskBlock(parseDesk(desk)))
}

/** Markdown → a plain line for the terminal: links keep their words, emphasis and tags go. */
export function plainText(md: string): string {
  return md
    .replace(/<span className="on-touch">[\s\S]*?<\/span>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|_|`)(.+?)\1/g, "$2")
    .replace(/\s+/g, " ")
    .trim()
}
