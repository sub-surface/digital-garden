/**
 * What happens to a room's message list: pure, so the live socket, the
 * catch-up fetch and an optimistic click all change it the same way.
 */
import type { ChatMessage, ChatReaction } from "@/types/chat"

/** Add (or take back) one reaction. `mine` marks it as the reader's own. */
export function withReaction(list: ChatReaction[] | undefined, emote: string, op: "add" | "remove", mine = false): ChatReaction[] {
  const all = list ?? []
  const had = all.find((r) => r.emote === emote)
  if (op === "add") {
    if (!had) return [...all, { emote, count: 1, reacted: mine }]
    return all.map((r) => (r === had ? { ...r, count: r.count + 1, reacted: mine || r.reacted } : r))
  }
  if (!had) return all
  if (had.count <= 1) return all.filter((r) => r !== had)
  return all.map((r) => (r === had ? { ...r, count: r.count - 1, reacted: mine ? false : r.reacted } : r))
}

/** Someone's messages and reactions are gone (a ban): drop them, and quotes of them. */
export function withoutPurged(list: ChatMessage[], ids: string[], reactions: { message_id: string; emote: string }[]): ChatMessage[] {
  const gone = new Set(ids)
  const byMessage = new Map<string, string[]>()
  for (const r of reactions) byMessage.set(r.message_id, [...(byMessage.get(r.message_id) ?? []), r.emote])
  return list.filter((m) => !gone.has(m.id)).map((m) => {
    const quoted = m.reply_to_message && gone.has(m.reply_to_message.id)
    const emotes = byMessage.get(m.id)
    if (!quoted && !emotes) return m
    return {
      ...m,
      reply_to_message: quoted ? null : m.reply_to_message,
      reactions: emotes ? emotes.reduce((rs, e) => withReaction(rs, e, "remove"), m.reactions ?? []) : m.reactions,
    }
  })
}

/**
 * Lay the newest page (oldest first) over what's on screen. The page is right
 * about everything it spans, so a message that was here when it was asked for
 * (`asked`) and isn't in it has been deleted. Older pages stay, unless so much
 * was missed that the page doesn't reach them: a hole nobody can see is worse
 * than scrolling back again. Returns whether the older pages were kept.
 */
export function mergeLatest(now: ChatMessage[], page: ChatMessage[], asked: Set<string>, whole: boolean): { messages: ChatMessage[]; keptOlder: boolean } {
  const local = new Map(now.map((m) => [m.id, m]))
  const inPage = new Set(page.map((m) => m.id))
  const fresh = page.map((m) => {
    const mine = local.get(m.id)
    // An edit that arrived while the page was on its way.
    return mine?.edited_at && mine.edited_at > (m.edited_at ?? "") ? { ...m, body: mine.body, edited_at: mine.edited_at } : m
  })
  const arrived = now.filter((m) => !inPage.has(m.id) && !asked.has(m.id))
  const at = now.findIndex((m) => inPage.has(m.id))
  const keptOlder = !whole && at > 0
  const older = keptOlder ? now.slice(0, at).filter((m) => page.length > 0 && m.created_at < page[0].created_at) : []
  return { messages: [...older, ...fresh, ...arrived], keptOlder: keptOlder || (!whole && at === 0) }
}
