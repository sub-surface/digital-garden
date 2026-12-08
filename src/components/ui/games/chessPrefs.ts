import { roomStore } from "@/rooms/roomStore"
import { BOT_FLAVOURS, type BotFlavour } from "@/lib/chessBot"

/** Which bot the chess board plays: the games room's own store, not the garden's. */
export const useChessSettings = roomStore(
  "chess",
  { bot: "casual" as BotFlavour },
  (saved) => (BOT_FLAVOURS.some((f) => f.value === saved.bot) ? { bot: saved.bot as BotFlavour } : {}),
)
