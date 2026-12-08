import { HOST_ROOMS, type HostRoomId } from "@/rooms"

/** The garden, or a room that owns its own subdomain (src/rooms). */
export type Shell = "main" | HostRoomId

let cached: Shell | null = null

/**
 * Which shell this page is. Read from the rooms table: a room's host, or its
 * VITE_*_MODE flag in dev, or (dev only) `?shell=<id>`, which is how the garden
 * opens a room's own window locally (`roomUrl`). Fixed for the page's life.
 */
export function currentShell(): Shell {
  if (cached) return cached
  if (typeof window === "undefined") return "main"
  const host = window.location.hostname
  let shell: Shell = "main"
  const forced = import.meta.env?.DEV ? new URLSearchParams(window.location.search).get("shell") : null
  for (const room of HOST_ROOMS) {
    if (host === room.host || room.dev() || forced === room.id) { shell = room.id; break }
  }
  cached = shell
  return shell
}

/** A hook in name (callers sit among hooks), a constant in fact. */
export function useShell(): Shell {
  return currentShell()
}

export function useIsWiki(): boolean {
  return useShell() === "wiki"
}
