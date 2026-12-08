/**
 * The wiki room's prompt commands, declared in src/rooms (help, completion)
 * and loaded from here the first time one runs.
 */
import type { TerminalCommand } from "@/features/terminal/types"
import { findNote } from "@/features/terminal/notes"
import { normalizeSlug } from "@/lib/slug"

type Run = TerminalCommand["run"]

export const edit: Run = (ctx, args) => {
  if (!args.length) return ctx.print("usage: edit <note>", "warning")
  const note = findNote(ctx, args.join(" "))
  const slug = note?.slug ?? normalizeSlug(args.join(" "))
  ctx.navigate(`https://wiki.subsurfaces.net/edit/${slug}`)
}

export const newPage: Run = (ctx) => ctx.navigate("https://wiki.subsurfaces.net/new")

export const admin: Run = (ctx) => ctx.navigate("https://wiki.subsurfaces.net/admin")
