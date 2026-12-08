/**
 * Rooms: the systems that live beside the notes (garden-reset decision 3,
 * docs/garden-reset.md §4). Each declares itself here, through one small
 * contract, and the core reads only this table:
 *
 *  - `note`: the companion note, the room's front door in the garden.
 *  - `host` / `dev` / `shell`: a room with its own subdomain renders its shell
 *    there instead of the garden. `useShell()` and AppShell read these, so a
 *    new subdomain is one entry here (plus its Worker custom domain).
 *  - `backgrounds`: pages of the room that draw their own board behind them.
 *    The store derives the drawn background from these (`effectiveBgMode`), so
 *    no component switches the background on navigation.
 *
 * Boundary (eslint.config.js, `no-restricted-imports`): core code never
 * imports a room's directory statically. The only way in is a loader here or a
 * `lazy(() => import(...))`. Keep this file pure data and loaders: the store,
 * the prompt and node scripts all import it.
 */
import type { ComponentType } from "react"
import type { BgMode } from "@/store"

export interface RoomDef {
  id: string
  title: string
  /** The companion note's slug. */
  note?: string
  /** The room's own subdomain, where its shell owns the whole page. */
  host?: string
  /** Local dev: true when a VITE_*_MODE flag forces this shell. */
  dev?: () => boolean
  /** Loads the shell rendered on `host`. */
  shell?: () => Promise<ComponentType>
  /** On `host`, also mount the garden's global overlays (settings, dock). */
  overlays?: boolean
  /** Page slug (lowercase) → the board that page draws behind itself. */
  backgrounds?: Readonly<Record<string, BgMode>>
}

/** Identity with the literal types kept, so room ids become a union. */
export function defineRoom<const R extends RoomDef>(room: R): R {
  return room
}

// import.meta.env is Vite's; node scripts (tsx) that reach the store have none.
const flag = (value: string | undefined) => () => value === "true"
const env: Record<string, string | undefined> = import.meta.env ?? {}

export const ROOMS = [
  defineRoom({
    id: "arcade",
    title: "Arcade",
    note: "arcade",
    backgrounds: { chess: "chess", hexo: "hexo", sigil: "chamber", collider: "chamber" },
  }),
  defineRoom({
    id: "os",
    title: "SUBSURFACES 95",
    host: "os.subsurfaces.net",
    dev: flag(env.VITE_OS_MODE),
    shell: () => import("@/features/os/OSShell").then((m) => m.OSShell),
    overlays: true,
  }),
  defineRoom({
    id: "wiki",
    title: "Wiki",
    note: "wiki",
    host: "wiki.subsurfaces.net",
    dev: flag(env.VITE_WIKI_MODE),
    shell: () => import("@/components/layout/WikiShell").then((m) => m.WikiShell),
    overlays: true,
  }),
  defineRoom({
    id: "chat",
    title: "philchat",
    host: "chat.subsurfaces.net",
    dev: flag(env.VITE_CHAT_MODE),
    shell: () => import("@/components/layout/ChatShell").then((m) => m.ChatShell),
  }),
  defineRoom({
    id: "music",
    title: "Turntable",
    note: "music-library",
    host: "music.subsurfaces.net",
    dev: flag(env.VITE_MUSIC_MODE),
    shell: () => import("@/components/layout/MusicShell").then((m) => m.MusicShell),
  }),
] as const

export type Room = (typeof ROOMS)[number]
export type RoomId = Room["id"]
/** Rooms with a subdomain of their own. */
export type HostRoom = Extract<Room, { host: string }>
export type HostRoomId = HostRoom["id"]

export const HOST_ROOMS = ROOMS.filter((r): r is HostRoom => "host" in r)

export function roomById(id: string): Room | undefined {
  return ROOMS.find((r) => r.id === id)
}

const PAGE_BACKGROUNDS: ReadonlyMap<string, BgMode> = new Map(
  ROOMS.flatMap((r) => ("backgrounds" in r ? Object.entries(r.backgrounds) : [])),
)

/** The board a page draws behind itself, if it has one. */
export function pageBackground(slug: string): BgMode | undefined {
  return PAGE_BACKGROUNDS.get(slug.toLowerCase())
}

/** The site address of a host room (dev: this origin with `?shell=<id>`). */
export function roomUrl(id: HostRoomId, path = "/"): string {
  const room = HOST_ROOMS.find((r) => r.id === id)!
  if (typeof window !== "undefined" && !window.location.hostname.endsWith("subsurfaces.net")) {
    const url = new URL(path, window.location.origin)
    url.searchParams.set("shell", id)
    return url.href
  }
  return `https://${room.host}${path}`
}
