/**
 * `/ban <user> [24h|7d|2w|permanent] [reason]`. A ban deletes everything its
 * target has said, so the lasting kind has to be asked for by name: with no
 * duration it's a day. `/unban` takes a username or the user id a ban prints,
 * since a banned account can change its name.
 */
export interface BanRequest {
  user_id?: string
  username?: string
  type: "temporary" | "permanent"
  duration_hours?: number
  reason?: string
}

const HOURS = { h: 1, d: 24, w: 168 } as const
const MAX_HOURS = 8760
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

/** Who a moderation command is about. */
export function banTarget(who: string): { user_id: string } | { username: string } {
  const name = who.replace(/^@/, "")
  return UUID.test(name) ? { user_id: name } : { username: name }
}

/** The request to send, or why it can't be. */
export function parseBan(args: string[]): BanRequest | { error: string } {
  const [who, ...rest] = args.filter(Boolean)
  if (!who || who === "@") return { error: "usage: /ban <username> [24h|7d|2w|permanent] [reason]" }
  let type: BanRequest["type"] = "temporary"
  let hours = 24
  const m = /^(\d+)([hdw])$/i.exec(rest[0] ?? "")
  if (m) {
    hours = Number(m[1]) * HOURS[m[2].toLowerCase() as keyof typeof HOURS]
    if (hours < 1 || hours > MAX_HOURS) return { error: "a temporary ban lasts from 1h to 52w; say permanent for longer" }
    rest.shift()
  } else if (/^perm(anent)?$/i.test(rest[0] ?? "")) {
    type = "permanent"
    rest.shift()
  }
  return {
    ...banTarget(who),
    type,
    ...(type === "temporary" ? { duration_hours: hours } : {}),
    ...(rest.length ? { reason: rest.join(" ") } : {}),
  }
}
