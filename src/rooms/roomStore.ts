/**
 * A room's own settings: a small persisted store per room, saved under
 * `garden-room-<id>`, so the garden's one store (src/store) holds only what
 * the garden itself reads. A room creates its store in its own directory
 * (ui/chat/chatPrefs.ts, ui/games/chessPrefs.ts) and nothing in core
 * imports it.
 *
 * Moving a setting out of the garden store must not lose a reader's choice.
 * ROOM_LEGACY names, per room, the garden-settings key each setting used to
 * live under; the garden store hands those values over when it loads
 * (adoptRoomLegacy, called from its merge), once, before it rewrites
 * garden-settings without them. A room's `clean` validates whatever it gets.
 */
import { create, type StoreApi, type UseBoundStore } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

export const ROOM_LEGACY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  chat: { density: "chatDensity", fontScale: "chatFontScale" },
  chess: { bot: "chessBot" },
}

const storageKey = (id: string) => `garden-room-${id}`

/** Give each room the settings it used to keep in garden-settings (or older raw keys), once. */
export function adoptRoomLegacy(saved: Record<string, unknown>): void {
  if (typeof localStorage === "undefined") return
  for (const [id, map] of Object.entries(ROOM_LEGACY)) {
    if (localStorage.getItem(storageKey(id)) !== null) continue
    const state: Record<string, unknown> = {}
    for (const [key, old] of Object.entries(map)) {
      const value = saved[old] ?? localStorage.getItem(old)
      if (value !== undefined && value !== null) state[key] = value
    }
    if (Object.keys(state).length) localStorage.setItem(storageKey(id), JSON.stringify({ state, version: 0 }))
  }
}

export type RoomStore<T extends object> = UseBoundStore<StoreApi<T & { set: (patch: Partial<T>) => void }>>

/** A room's persisted settings: `defaults`, overlaid with whatever `clean` accepts from storage. */
export function roomStore<T extends object>(
  id: string,
  defaults: T,
  clean: (saved: Record<string, unknown>) => Partial<T>,
): RoomStore<T> {
  const keys = Object.keys(defaults) as (keyof T)[]
  return create<T & { set: (patch: Partial<T>) => void }>()(
    persist(
      (set) => ({ ...defaults, set: (patch: Partial<T>) => set(patch as Partial<T & { set: never }>) }),
      {
        name: storageKey(id),
        storage: createJSONStorage(() => localStorage),
        partialize: (s) => Object.fromEntries(keys.map((k) => [k, s[k]])) as Partial<T>,
        merge: (persisted, current) => ({ ...current, ...clean((persisted ?? {}) as Record<string, unknown>) }),
      },
    ),
  )
}
