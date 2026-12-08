/**
 * Finding notes from the prompt: completion and lookup by slug or title.
 * Shared by the core registry and the commands rooms contribute.
 */
import type { TerminalContext, TerminalNote } from "./types"
import { normalizeSlug } from "@/lib/slug"

export function matchesPrefix(values: readonly string[], value: string): string[] {
  const q = value.toLowerCase()
  return Array.from(new Set(values.filter((candidate) => candidate.toLowerCase().startsWith(q)))).sort()
}

export function noteCompletions(ctx: TerminalContext, value: string): string[] {
  return matchesPrefix(ctx.notes().map((note) => note.slug), value)
}

/** Exact slug, exact title, slug tail, then title substring. */
export function findNote(ctx: TerminalContext, query: string): TerminalNote | null {
  const q = normalizeSlug(query)
  const notes = ctx.notes()
  return (
    notes.find((n) => normalizeSlug(n.slug) === q) ??
    notes.find((n) => n.title.toLowerCase() === query.toLowerCase()) ??
    notes.find((n) => normalizeSlug(n.slug).endsWith(`/${q}`)) ??
    notes.find((n) => n.title.toLowerCase().includes(query.toLowerCase())) ??
    null
  )
}
