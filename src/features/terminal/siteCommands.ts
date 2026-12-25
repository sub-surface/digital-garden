/**
 * Commands that act on the site around the prompt: the look of the page, the
 * reader, the note you are on. Every QuickControls action has a command here,
 * so the bar is a shortcut for the prompt rather than a second interface.
 *
 * They read and write the store directly. That is fine for the dock and the
 * /terminal page, which live inside a garden shell; the OS has its own desktop
 * and never sees these (`only`).
 */

import { BG_MODES, BG_META, RECORD_FACES, ROYGBIV_ACCENTS, effectiveBgMode, isAmbientMode, isRecordFace, useStore } from "@/store"
import { HOTKEY_GROUPS, hotkeysForShell, type Shell } from "@/config/hotkeys"
import { currentShell } from "@/hooks/useShell"
import type { TerminalCommand, TerminalContext } from "./types"
import { FLURRY, guessPlace, lightPhase, moonPhase, nextTurn, seasonOf, solarElevation, weatherWords, type Particle } from "@/features/ambience/sky"
import { MODES } from "@/config/modes"
import { MOODS, QUIPS, contextualQuip, listeningQuip, pickFrom } from "@/features/glorp/glorp"
import { nowPlaying } from "@/lib/musicSignal"
import { readTrail } from "./trail"
import { ApiError, apiErrorMessage, apiGet, apiPost, apiPut } from "@/lib/api"
import { DESK_SLUG, longDate, parseDesk, plainText, serializeDesk, setLead, setShelf, shelfIndex, type Desk } from "@/lib/desk-source"
import { foundHaiku } from "@/lib/found-haiku"
import { drawerBlurb, drawerPick, drawerWhen } from "@/lib/drawer"
import { splitCapture } from "@/lib/seedling"
import { isLandableNote } from "@/hooks/useRandomNote"
import { isIsoDate, localIso } from "@/lib/iso-day"
import { formatMoment } from "@/lib/musicLink"

const PARTICLES: Particle[] = ["snow", "leaves", "blossom", "motes", "rain"]

const ACCENT_NAMES = ["red", "orange", "amber", "green", "blue", "indigo", "violet"] as const

function prefix(values: readonly string[], value: string): string[] {
  const q = value.toLowerCase()
  return values.filter((v) => v.toLowerCase().startsWith(q))
}

/** The note the reader is on, if any. */
function currentNote() {
  const { activeGraphSlug, contentIndex } = useStore.getState()
  if (!activeGraphSlug || !contentIndex) return null
  const key = activeGraphSlug.toLowerCase()
  const entry = contentIndex[activeGraphSlug] ?? Object.values(contentIndex).find((n) => n.slug.toLowerCase() === key)
  return entry ?? null
}

/** h2–h4 of the article on screen, read from the DOM (it is already rendered). */
function headings(): { id: string; text: string; level: number }[] {
  const root = document.getElementById("main-content")
  if (!root) return []
  return Array.from(root.querySelectorAll<HTMLElement>("h2[id], h3[id], h4[id]")).map((el) => ({
    id: el.id,
    text: (el.textContent ?? "").trim(),
    level: Number(el.tagName[1]),
  }))
}

async function copy(ctx: TerminalContext, text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text)
    ctx.print(`copied ${what}: ${text}`, "success")
  } catch {
    ctx.print(`could not reach the clipboard. ${what}: ${text}`, "warning")
  }
}

function noNote(ctx: TerminalContext) {
  ctx.print("no note open here.", "muted")
}

function shellOf(): Shell {
  return currentShell()
}

export const SITE_COMMANDS: TerminalCommand[] = [
  {
    name: "here",
    aliases: ["whereami", "pwd"],
    group: "site",
    only: ["dock"],
    help: { usage: "here", description: "About the note you are reading" },
    run: (ctx) => {
      const note = currentNote()
      if (!note) return noNote(ctx)
      ctx.print(note.title, "accent")
      const facts = [
        note.date && `dated ${note.date}`,
        note.readingTime && `${note.readingTime} min read`,
        note.growth && `growth: ${note.growth}`,
      ].filter(Boolean)
      if (facts.length) ctx.print(`  ${facts.join(" · ")}`, "muted")
      if (note.tags?.length) ctx.print(`  ${note.tags.map((t) => `#${t}`).join(" ")}`, "muted")
      ctx.print(`  links out ${note.links?.length ?? 0} · linked from ${note.backlinks?.length ?? 0}`, "muted")
      const hs = headings()
      if (hs.length) ctx.print("  `toc` for its sections, `backlinks` for what points here.", "muted")
    },
  },
  {
    name: "toc",
    aliases: ["contents"],
    group: "site",
    only: ["dock"],
    help: { usage: "toc", description: "Sections of the note on screen" },
    run: (ctx) => {
      const hs = headings()
      if (!hs.length) return ctx.print("this page has no sections.", "muted")
      for (const h of hs) ctx.print(`${"  ".repeat(h.level - 1)}${h.text}`)
      ctx.print("`goto <section>` jumps there (Tab completes).", "muted")
    },
  },
  {
    name: "goto",
    aliases: ["jump"],
    group: "site",
    only: ["dock"],
    help: { usage: "goto <section>", description: "Scroll to a section of this note" },
    complete: (_ctx, value) => prefix(headings().map((h) => h.text), value),
    run: (ctx, args) => {
      const q = args.join(" ").toLowerCase()
      if (!q) return ctx.print("usage: goto <section>", "warning")
      const hs = headings()
      const hit = hs.find((h) => h.text.toLowerCase() === q) ?? hs.find((h) => h.text.toLowerCase().includes(q))
      if (!hit) return ctx.print(`goto: no section matching '${args.join(" ")}'`, "error")
      document.getElementById(hit.id)?.scrollIntoView({ behavior: "smooth", block: "start" })
      ctx.print(`→ ${hit.text}`, "accent")
    },
  },
  {
    name: "top",
    group: "site",
    only: ["dock"],
    help: { usage: "top", description: "Back to the top of the page" },
    run: (ctx) => {
      document.getElementById("main-content")?.scrollTo({ top: 0, behavior: "smooth" })
      ctx.print("↑", "muted")
    },
  },
  {
    name: "backlinks",
    aliases: ["refs"],
    group: "site",
    only: ["dock"],
    help: { usage: "backlinks", description: "Notes that link to this one" },
    run: (ctx) => {
      const note = currentNote()
      if (!note) return noNote(ctx)
      const index = useStore.getState().contentIndex ?? {}
      const refs = (note.backlinks ?? []).map((slug) => index[slug]).filter((n) => n && !n.private)
      if (!refs.length) return ctx.print("nothing links here yet.", "muted")
      for (const ref of refs) ctx.print(`  ${ref!.title}  \`open ${ref!.slug}\``)
    },
  },
  {
    name: "cite",
    aliases: ["wikilink"],
    group: "site",
    only: ["dock"],
    help: { usage: "cite", description: "Copy a [[wikilink]] to this note" },
    run: (ctx) => {
      const note = currentNote()
      if (!note) return noNote(ctx)
      return copy(ctx, `[[${note.title}]]`, "wikilink")
    },
  },
  {
    name: "share",
    aliases: ["link", "url"],
    group: "site",
    only: ["dock"],
    help: { usage: "share", description: "Copy this page's address" },
    run: (ctx) => copy(ctx, window.location.href, "link"),
  },
  {
    name: "moment",
    group: "music",
    only: ["dock"],
    help: { usage: "moment", description: "Copy a link to this moment of the track, for a note" },
    run: (ctx) => {
      const track = ctx.music.tracks[ctx.music.currentTrackIndex]
      if (!track) return ctx.print("nothing on the turntable.", "muted")
      const at = formatMoment(ctx.music.position())
      const label = track.title.replace(/[[\]]/g, "\\$&") // "Sweden [C418 Ahh Mix]" would end the link text early
      return copy(ctx, `[${label}, ${at}](<music:${track.title}@${at}>)`, "link")
    },
  },
  {
    name: "record",
    group: "music",
    only: ["dock"],
    help: { usage: "record [score|pressing|disc]", description: "How the record looks" },
    complete: (_ctx, value) => prefix(RECORD_FACES.map((f) => f.value), value),
    run: (ctx, args) => {
      const store = useStore.getState()
      const want = args[0]?.toLowerCase()
      if (want && !isRecordFace(want)) return ctx.print(`record: ${RECORD_FACES.map((f) => f.value).join(", ")}`, "error")
      if (isRecordFace(want)) store.setRecordFace(want)
      const face = RECORD_FACES.find((f) => f.value === (want ?? store.recordFace))!
      ctx.print(`${face.label}. ${face.about}`, want ? "success" : "muted")
    },
  },
  {
    name: "bg",
    aliases: ["background"],
    group: "site",
    only: ["dock", "page"],
    help: { usage: "bg [mode|next|off|beat]", description: "Change the background (beat: move to the music)" },
    complete: (_ctx, value) => prefix(["next", "off", "on", "beat", ...BG_MODES], value),
    run: (ctx, args) => {
      const store = useStore.getState()
      const arg = args[0]?.toLowerCase()
      if (!arg) {
        ctx.print(`background: ${BG_META[store.bgMode]?.label ?? store.bgMode}`, "accent")
        ctx.print(`  ${BG_MODES.join(" · ")}`, "muted")
        return
      }
      if (arg === "beat") {
        const want = args[1]?.toLowerCase()
        const on = want === "on" ? true : want === "off" ? false : !store.bgBeat
        store.setBgBeat(on)
        return ctx.print(on ? "the background moves to the music." : "the background keeps its own time.", "muted")
      }
      if (arg === "next") {
        store.cycleBgMode()
      } else if (arg === "off") {
        store.setBgEnabled(false)
        return ctx.print("background off. `bg on` brings it back.", "muted")
      } else if (arg === "on") {
        store.setBgEnabled(true)
      } else if (isAmbientMode(arg)) {
        store.setBgMode(arg)
        if (!store.bgEnabled) store.setBgEnabled(true)
      } else {
        return ctx.print(`bg: no mode '${arg}'`, "error")
      }
      const after = useStore.getState()
      const mode = after.bgMode
      ctx.print(`background: ${BG_META[mode]?.label ?? mode} — ${BG_META[mode]?.desc ?? ""}`, "success")
      const drawn = effectiveBgMode(after)
      if (drawn !== mode) ctx.print(`this page keeps its own (${BG_META[drawn]?.label ?? drawn}) while you're here.`, "muted")
    },
  },
  {
    name: "accent",
    aliases: ["colour", "color"],
    group: "site",
    only: ["dock", "page"],
    help: { usage: "accent [next|red|…|violet]", description: "Change the accent colour" },
    complete: (_ctx, value) => prefix(["next", ...ACCENT_NAMES], value),
    run: (ctx, args) => {
      const store = useStore.getState()
      const arg = args[0]?.toLowerCase()
      if (!arg || arg === "next") store.cycleAccent()
      else {
        const i = ACCENT_NAMES.indexOf(arg as (typeof ACCENT_NAMES)[number])
        if (i === -1) return ctx.print(`accent: expected one of ${ACCENT_NAMES.join(", ")}`, "error")
        store.setAccentBase(ROYGBIV_ACCENTS[i])
      }
      const now = useStore.getState().accentBase
      const name = ACCENT_NAMES[ROYGBIV_ACCENTS.indexOf(now)] ?? now
      ctx.print(`accent: ${name}`, "success")
    },
  },
  {
    name: "reader",
    aliases: ["focus"],
    group: "site",
    only: ["dock"],
    help: { usage: "reader [on|off|bigger|smaller|wider|narrower]", description: "Reader mode and its typography" },
    complete: (_ctx, value) => prefix(["on", "off", "bigger", "smaller", "wider", "narrower"], value),
    run: (ctx, args) => {
      const store = useStore.getState()
      const arg = args[0]?.toLowerCase()
      if (!arg) store.toggleReaderMode()
      else if (arg === "on" || arg === "off") {
        if (store.isReaderMode !== (arg === "on")) store.toggleReaderMode()
      } else if (arg === "bigger") store.cycleReaderScale(1)
      else if (arg === "smaller") store.cycleReaderScale(-1)
      else if (arg === "wider") store.cycleReaderMeasure(1)
      else if (arg === "narrower") store.cycleReaderMeasure(-1)
      else return ctx.print(`reader: unknown option '${arg}'`, "error")
      const s = useStore.getState()
      ctx.print(
        `reader ${s.isReaderMode ? "on" : "off"} · ${Math.round(s.readerScale * 100)}% · ${s.readerMeasureCh}ch`,
        "success",
      )
    },
  },
  {
    name: "look",
    aliases: ["settings", "prefs"],
    group: "site",
    only: ["dock", "page"],
    help: { usage: "look", description: "Open settings: look, reading, background" },
    run: (ctx) => {
      useStore.getState().toggleThemePanel()
      ctx.print("settings toggled (\\ does the same)", "muted")
    },
  },
  {
    name: "player",
    aliases: ["turntable"],
    group: "music",
    only: ["dock"],
    help: { usage: "player", description: "Open the music player" },
    run: (ctx) => {
      if (shellOf() !== "main") return ctx.print("the turntable lives on subsurfaces.net.", "muted")
      const store = useStore.getState()
      const open = store.music === "player"
      store.setMusic(open ? "bar" : "player")
      ctx.print(open ? "player closed" : "player open", "muted")
    },
  },
  {
    name: "philchat",
    aliases: ["room"],
    group: "people",
    only: ["dock"],
    help: { usage: "philchat", description: "Open philchat in the dock" },
    run: (ctx) => {
      if (shellOf() === "chat") return ctx.print("you are already in philchat.", "muted")
      useStore.getState().openDock("chat")
    },
  },
  {
    name: "mode",
    aliases: ["go"],
    group: "site",
    only: ["dock", "page"],
    help: { usage: "mode [notes|wiki|os|arcade]", description: "Switch between the site's rooms" },
    complete: (_ctx, value) => prefix(MODES.map((m) => m.id), value),
    run: (ctx, args) => {
      const id = args[0]?.toLowerCase()
      if (!id) {
        ctx.print("the rooms:", "accent")
        for (const m of MODES) ctx.print(`  ${m.id.padEnd(8)}${m.href}`, "muted")
        return
      }
      const mode = MODES.find((m) => m.id === id)
      if (!mode) return ctx.print(`mode: no room called '${id}'`, "error")
      ctx.print(`→ ${mode.label}`, "accent")
      const here = window.location.hostname.replace(/^www\./, "")
      if (here === "subsurfaces.net" && (id === "notes" || id === "arcade")) ctx.open(id === "notes" ? "" : "arcade", mode.label)
      else ctx.navigate(mode.href)
    },
  },
  {
    name: "boot",
    aliases: ["reboot"],
    group: "toys",
    only: ["dock"],
    help: { usage: "boot", description: "Watch the machine boot (the procedural terminal)" },
    run: (ctx) => {
      ctx.print("rebooting into the terminal...", "accent")
      ctx.navigate("https://subsurfaces.net/terminal")
    },
  },
  {
    name: "season",
    aliases: ["flurry"],
    group: "toys",
    only: ["dock", "page"],
    help: { usage: "season [snow|leaves|blossom|motes|rain]", description: "A flurry of the season (or the one you name)" },
    complete: (_ctx, value) => prefix(PARTICLES, value),
    run: (ctx, args) => {
      const arg = args[0]?.toLowerCase() as Particle | undefined
      if (arg && !PARTICLES.includes(arg)) return ctx.print(`season: try ${PARTICLES.join(", ")}`, "error")
      const season = seasonOf(new Date(), (useStore.getState().weatherNow?.lat ?? 1) < 0)
      const kind = arg ?? FLURRY[season]
      useStore.getState().requestFlurry(kind)
      ctx.print(arg ? `${kind}.` : `${season}: ${kind}.`, "accent")
    },
  },
  {
    name: "sky",
    aliases: ["moon", "weather"],
    group: "toys",
    only: ["dock", "page"],
    help: { usage: "sky", description: "The season, the sun, the moon, and the weather if it's on" },
    run: (ctx) => {
      const now = new Date()
      const weather = useStore.getState().weatherNow
      const place = weather ? { lat: weather.lat, lon: weather.lon } : guessPlace(now)
      const southern = place.lat < 0
      const moon = moonPhase(now)
      const next = nextTurn(now, southern)
      const days = Math.ceil((next.at.getTime() - now.getTime()) / 86_400_000)
      ctx.print(`${seasonOf(now, southern)}, ${days} days until ${next.season}`, "accent")
      ctx.print(`  sun   ${lightPhase(now, place.lat, place.lon)} (${solarElevation(now, place.lat, place.lon).toFixed(0)}° ${weather ? "above you" : "by your timezone's guess"})`, "muted")
      ctx.print(`  moon  ${moon.name}, ${moon.age.toFixed(1)} days old`, "muted")
      if (weather) {
        ctx.print(`  out   ${weatherWords(weather.code)}${weather.temperature !== null ? `, ${Math.round(weather.temperature)}°C` : ""}`, "muted")
      } else {
        ctx.print("  live weather is off (Settings → Sky).", "muted")
      }
    },
  },
  {
    name: "trail",
    aliases: ["path", "breadcrumbs"],
    group: "site",
    only: ["dock"],
    help: { usage: "trail", description: "The notes you've walked through this visit" },
    run: (ctx) => {
      const index = useStore.getState().contentIndex ?? {}
      const steps = readTrail().filter((s) => index[s.slug])
      if (!steps.length) return ctx.print("no trail yet. go for a walk.", "muted")
      const start = steps[0].at
      steps.forEach((step, i) => {
        const mins = Math.round((step.at - start) / 60_000)
        ctx.print(`  ${String(i + 1).padStart(2)}  ${index[step.slug]!.title}${mins ? `  (+${mins}m)` : ""}`)
      })
      ctx.print(`  ${steps.length} notes. \`thread\` pulls the next one.`, "muted")
    },
  },
  {
    name: "thread",
    aliases: ["onward", "follow"],
    group: "site",
    only: ["dock"],
    help: { usage: "thread", description: "Follow a link from this note to one you haven't read yet" },
    run: (ctx) => {
      const note = currentNote()
      if (!note) return noNote(ctx)
      const index = useStore.getState().contentIndex ?? {}
      const seen = new Set(readTrail().map((s) => s.slug))
      const neighbours = [...(note.links ?? []), ...(note.backlinks ?? [])]
        .filter((slug, i, all) => all.indexOf(slug) === i && index[slug] && !index[slug]!.private && !index[slug]!.system)
      if (!neighbours.length) return ctx.print("this note is an island. try `random`.", "muted")
      const fresh = neighbours.filter((slug) => !seen.has(slug))
      const next = pickFrom(fresh.length ? fresh : neighbours)
      const how = (note.links ?? []).includes(next) ? "links to" : "is linked from"
      ctx.print(`${note.title} ${how}`, "muted")
      ctx.print(`→ ${index[next]!.title}`, "accent")
      if (!fresh.length) ctx.print("(you've read every neighbour; here's an old friend)", "muted")
      ctx.open(next, index[next]!.title)
    },
  },
  {
    name: "ponder",
    aliases: ["muse"],
    group: "toys",
    only: ["dock", "page"],
    help: { usage: "ponder", description: "A thought from somewhere in the garden" },
    run: (ctx) => {
      const notes = Object.values(useStore.getState().contentIndex ?? {}).filter(
        (n) => n.excerpt && n.excerpt.length > 60 && !n.private && !n.draft && !n.system,
      )
      if (!notes.length) return ctx.print("the garden is quiet.", "muted")
      const note = pickFrom(notes)
      // One sentence from the opening paragraph, so it reads as a thought.
      const sentences = note.excerpt!.match(/[^.!?]+[.!?]+/g) ?? [note.excerpt!]
      const line = pickFrom(sentences.filter((s) => s.trim().length > 30)) ?? sentences[0]
      ctx.print("")
      ctx.print(`  “${line.trim()}”`, "accent")
      ctx.print(`    from ${note.title}  \`open ${note.slug}\``, "muted")
    },
  },
  {
    name: "glorp",
    aliases: ["alien"],
    group: "toys",
    only: ["dock", "page"],
    help: { usage: "glorp", description: "Say hello to glorp (it may come over)" },
    run: (ctx) => {
      const song = nowPlaying()
      const frames: readonly (readonly string[])[] = song ? MOODS.dancing : MOODS.happy
      const [antennae, face, body] = pickFrom(frames)
      ctx.printLines(["", `   ${antennae}`, `   ${face}`, `   ${body}`], "success")
      if (song) {
        ctx.print(`glorp: ${listeningQuip(song)}`, "accent")
        useStore.getState().callGlorp()
        return
      }
      const { contentIndex, activeGraphSlug } = useStore.getState()
      const note = contentIndex?.[activeGraphSlug]
      const now = new Date()
      const said = contextualQuip({
        date: now,
        season: seasonOf(now),
        moon: moonPhase(now).name,
        noteTitle: note && activeGraphSlug !== "index" ? note.title : null,
      })
      ctx.print(`glorp: ${said ?? pickFrom(QUIPS.happy)}`, "accent")
      useStore.getState().callGlorp()
    },
  },
  {
    name: "keys",
    aliases: ["shortcuts", "hotkeys"],
    group: "system",
    only: ["dock", "page"],
    help: { usage: "keys", description: "Keyboard shortcuts" },
    run: (ctx) => {
      const keys = hotkeysForShell(shellOf())
      for (const group of HOTKEY_GROUPS) {
        const rows = keys.filter((k) => k.group === group)
        if (!rows.length) continue
        ctx.print("")
        ctx.print(`  ${group.toLowerCase()}`, "accent")
        for (const k of rows) ctx.print(`    ${k.keys.join("+").padEnd(9)}${k.label}`, "muted")
      }
      ctx.print("")
      ctx.print("  in the prompt: Tab completes, ↑↓ walk history or suggestions, Esc clears then closes.", "muted")
    },
  },
  {
    name: "jot",
    group: "content",
    only: ["dock", "page"],
    requireRole: "admin",
    help: { usage: "jot [-t] <text>", description: "Add a paragraph to today's daily note (-t stamps the time)" },
    run: async (ctx, args) => {
      const stamp = args[0] === "-t"
      const text = (stamp ? args.slice(1) : args).join(" ").trim()
      if (!text) return ctx.print("usage: jot [-t] <text>   (the line goes to the end of today's draft)", "muted")
      const token = await ownerToken()
      if (!token) return ctx.requireLogin()
      const now = new Date()
      try {
        const res = await apiPost<{ iso: string; fresh: boolean }>("/api/write/jot", {
          iso: localIso(now),
          text,
          stamp: stamp ? `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` : undefined,
        }, { token })
        ctx.print(`jotted to ${res.iso}${res.fresh ? " (a new day started)" : ""}. \`write\` opens the desk.`, "success")
      } catch (e) {
        ctx.print(`jot: ${apiErrorMessage(e, "could not reach the desk")}`, "error")
      }
    },
  },
  {
    name: "desk",
    group: "content",
    only: ["dock", "page"],
    help: {
      usage: "desk [haiku [again|keep]|drawer [again]|<shelf> <text>|<shelf> -|note <text>|capture <title> [:: text]|publish|discard]",
      description: "What's on the desk: a found haiku, an old note from the drawer (the owner rearranges it, plants seedlings, publishes)",
    },
    complete: (_ctx, value) => prefix(["haiku", "drawer", "capture", "publish", "discard", "note", ...deskLabels()], value),
    run: (ctx, args) => runDesk(ctx, args),
  },
  {
    name: "write",
    group: "content",
    only: ["dock", "page"],
    requireRole: "admin",
    help: { usage: "write [YYYY-MM-DD]", description: "Open the writing desk on today (or a day)" },
    run: (ctx, args) => {
      const day = args[0]
      if (day && !isIsoDate(day)) return ctx.print("write: give the day as YYYY-MM-DD", "error")
      ctx.open(day ? `write/${day}` : "write", "Desk")
    },
  },
]

/** The signed-in owner's access token, or null. Lazily: supabase.ts loads on demand (gotcha #23). */
async function ownerToken(): Promise<string | null> {
  const { loadSupabase } = await import("@/lib/supabase")
  return (await (await loadSupabase())?.auth.getSession())?.data.session?.access_token ?? null
}

// ── the desk (src/lib/desk-source.ts) ──

/** Shelf labels for completion: the staged desk's, lowercased. */
function deskLabels(): string[] {
  const draft = useStore.getState().deskDraft
  return draft ? parseDesk(draft.source).shelves.map((s) => s.label.toLowerCase()) : ["making", "reading", "listening"]
}

function printDesk(ctx: TerminalContext, desk: Desk, staged: string[] | null) {
  const when = desk.updated ? ` · updated ${longDate(desk.updated)}` : ""
  ctx.print("")
  ctx.print(`  on the desk${when}`, "accent")
  if (desk.lead) ctx.print(`  ${plainText(desk.lead)}`, "muted")
  const width = Math.max(8, ...desk.shelves.map((s) => s.label.length + 2))
  for (const s of desk.shelves) ctx.print(`  ${s.label.toLowerCase().padEnd(width)}${plainText(s.text)}`)
  if (!desk.shelves.length) ctx.print("  (bare)", "muted")
  if (staged) {
    ctx.print("")
    ctx.print(`  unpublished: ${staged.join(", ")}. \`desk publish\` commits them (one deploy), \`desk discard\` drops them.`, "accent")
  }
}

/** The published desk's source, or null. */
async function publishedDesk(ctx: TerminalContext): Promise<string | null> {
  const note = ctx.notes().find((n) => n.slug === DESK_SLUG)
  return note ? ctx.fetchNote(note.contentPath) : null
}

/** How far `again` has gone today: the haiku's and the drawer's turns, and the last haiku shown. */
const rummage = { day: "", haiku: 0, drawer: 0, last: null as string[] | null }

function dayNumber(iso: string): number {
  return Math.floor(Date.parse(`${iso}T00:00:00Z`) / 864e5)
}

/** `desk haiku [again|keep]`: a 5-7-5 found in the desk's own words (src/lib/found-haiku.ts). */
async function deskHaiku(ctx: TerminalContext, how: string | undefined, owner: boolean) {
  const store = useStore.getState()
  if (how === "keep") {
    if (!owner) return ctx.print("only the owner can pin a haiku to the desk.", "muted")
    if (!rummage.last) return ctx.print("no haiku yet. `desk haiku` finds one.", "muted")
    return runDesk(ctx, ["note", rummage.last.map((l) => `*${l}*`).join("  \n")])
  }
  const source = (owner && store.deskDraft?.source) || await publishedDesk(ctx)
  if (!source) return ctx.print("the desk is bare; nothing to find a poem in.", "muted")
  const desk = parseDesk(source)
  const passages = desk.shelves.map((s) => plainText(s.text))
  if (how === "again") rummage.haiku++
  const poem = foundHaiku(passages, dayNumber(localIso(new Date())) * 31 + rummage.haiku)
  if (!poem) return ctx.print("no haiku on the desk today; the shelves are too sparse.", "muted")
  rummage.last = poem
  ctx.print("")
  for (const line of poem) ctx.print(`  ${line}`, "accent")
  ctx.print("")
  ctx.print(`  found on the desk. \`desk haiku again\` for another${owner ? ", `desk haiku keep` pins it as the desk's note" : ""}.`, "muted")
}

/** `desk drawer [again]`: the day's old note (src/lib/drawer.ts), the one under the desk. */
function deskDrawer(ctx: TerminalContext, how: string | undefined) {
  const index = useStore.getState().contentIndex
  if (!index) return ctx.print("the drawer is stuck (the garden's index hasn't loaded yet).", "muted")
  if (how === "again") rummage.drawer++
  const note = drawerPick(Object.values(index), localIso(new Date()), rummage.drawer, (slug) => isLandableNote(slug, {}))
  if (!note) return ctx.print("the drawer is empty.", "muted")
  ctx.print(`  in the drawer${rummage.drawer ? ", further back" : ""}: ${note.title} (${drawerWhen(note)})`, "accent")
  const blurb = drawerBlurb(note, 200)
  if (blurb) ctx.print(`  ${blurb}`, "muted")
  ctx.print(`  \`open ${note.slug}\` takes it out; \`desk drawer again\` rummages further.`, "muted")
}

async function runDesk(ctx: TerminalContext, args: string[]): Promise<void> {
  const store = useStore.getState()
  const owner = ctx.user()?.role === "admin"
  const draft = store.deskDraft
  const verb = args[0]?.toLowerCase()
  const today = localIso(new Date())
  if (rummage.day !== today) Object.assign(rummage, { day: today, haiku: 0, drawer: 0 })

  // Just looking: everyone sees the published desk; the owner sees their staged one.
  if (!verb) {
    if (owner && draft) return printDesk(ctx, parseDesk(draft.source), draft.changes)
    const source = await publishedDesk(ctx)
    if (!source) return ctx.print("the desk is bare today.", "muted")
    return printDesk(ctx, parseDesk(source), null)
  }
  if (verb === "haiku") return deskHaiku(ctx, args[1]?.toLowerCase(), owner)
  if (verb === "drawer") return deskDrawer(ctx, args[1]?.toLowerCase())
  if (!owner) return ctx.print("only the owner rearranges the desk. `desk`, `desk haiku` and `desk drawer` are for everyone.", "muted")

  if (verb === "discard") {
    if (!draft) return ctx.print("nothing staged.", "muted")
    store.setDeskDraft(null)
    return ctx.print("desk changes dropped.", "success")
  }

  const token = await ownerToken()
  if (!token) return ctx.requireLogin()

  if (verb === "capture") {
    const { title, text } = splitCapture(args.slice(1).join(" "))
    if (!title) return ctx.print("usage: desk capture <title> [:: a line or two]", "muted")
    ctx.print("planting...", "muted")
    try {
      const res = await apiPost<{ commit: string; path: string }>("/api/desk/capture", { title, text }, { token })
      ctx.print(`planted ${res.path} (${res.commit.slice(0, 7)}). it's in the vault at your next pull.`, "success")
      ctx.print("private keeps it off this site, not off GitHub: the repo is public, so anyone can read it there.", "muted")
    } catch (e) {
      ctx.print(`desk: ${apiErrorMessage(e, "could not plant the seedling")}`, "error")
    }
    return
  }

  if (verb === "publish") {
    if (!draft) return ctx.print("nothing staged. Put something on a shelf first: `desk reading …`", "muted")
    ctx.print("publishing the desk...", "muted")
    try {
      const res = await apiPut<{ commit?: string; url?: string; unchanged?: boolean }>(
        "/api/desk",
        { source: draft.source, base: draft.base, summary: draft.changes.join(", ") },
        { token },
      )
      store.setDeskDraft(null)
      if (res.unchanged) return ctx.print("master already has this desk. nothing to do.", "muted")
      ctx.print(`published (${res.commit?.slice(0, 7)}). the homepage catches up when the deploy lands, about a minute.`, "success")
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        return ctx.print("the desk changed on master since you started (an Obsidian edit?). `desk discard`, then redo it on the new desk.", "error")
      }
      ctx.print(`desk: ${apiErrorMessage(e, "could not publish")}`, "error")
    }
    return
  }

  // An edit: start from master's desk the first time, then keep staging.
  let base = draft
  if (!base) {
    try {
      const repo = await apiGet<{ source: string }>("/api/desk", { token })
      base = { base: repo.source, source: repo.source, changes: [] }
    } catch (e) {
      return ctx.print(`desk: ${apiErrorMessage(e, "could not read the desk")}`, "error")
    }
  }
  const desk = parseDesk(base.source)
  const unquote = (t: string) => t.trim().replace(/^"(.*)"$/s, "$1").trim()
  const rest = args.join(" ")
  let next: Desk
  let change: string

  if (verb === "note") {
    const text = unquote(args.slice(1).join(" "))
    next = setLead(desk, text === "-" ? "" : text, today)
    change = text === "-" ? "cleared the note" : "the note"
  } else {
    // The shelf: a "quoted label", else the longest existing label the words
    // start with ("looking at …"), else the first word (a new shelf).
    let label: string
    let text: string
    const quoted = /^"([^"]+)"\s*(.*)$/s.exec(rest)
    if (quoted) {
      [label, text] = [quoted[1], quoted[2]]
    } else {
      const words = rest.split(/\s+/)
      let n = 1
      for (let k = Math.min(words.length, 4); k >= 1; k--) {
        if (shelfIndex(desk, words.slice(0, k).join(" ")) >= 0) { n = k; break }
      }
      label = words.slice(0, n).join(" ")
      text = words.slice(n).join(" ")
    }
    text = unquote(text)
    if (!text) {
      const at = shelfIndex(desk, label)
      return ctx.print(at >= 0 ? `${desk.shelves[at].label.toLowerCase()}: ${plainText(desk.shelves[at].text)}` : `no '${label}' shelf. \`desk ${label} <text>\` adds one.`, "muted")
    }
    const clearing = text === "-"
    if (clearing && shelfIndex(desk, label) < 0) return ctx.print(`no '${label}' shelf to clear.`, "muted")
    next = setShelf(desk, label, clearing ? null : text, today)
    change = clearing ? `cleared ${label.toLowerCase()}` : label.toLowerCase()
  }

  const changes = base.changes.includes(change) ? base.changes : [...base.changes, change]
  store.setDeskDraft({ base: base.base, source: serializeDesk(next), changes })
  printDesk(ctx, next, changes)
}
