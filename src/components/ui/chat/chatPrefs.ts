import { roomStore } from "@/rooms/roomStore"

/** How the chat room is set (ChatSettings): the chat room's own store, not the garden's. */
export type ChatDensity = "compact" | "comfortable" | "spacious"

const DENSITIES: readonly ChatDensity[] = ["compact", "comfortable", "spacious"]

export const useChatSettings = roomStore(
  "chat",
  { density: "comfortable" as ChatDensity, fontScale: 1 },
  (saved) => ({
    ...(DENSITIES.includes(saved.density as ChatDensity) && { density: saved.density as ChatDensity }),
    ...(Number(saved.fontScale) > 0 && { fontScale: Number(saved.fontScale) }),
  }),
)
