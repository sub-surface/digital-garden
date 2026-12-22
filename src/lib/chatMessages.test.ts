// @vitest-environment node
import { describe, expect, it } from "vitest"
import { mergeLatest, withReaction, withoutPurged } from "./chatMessages"
import type { ChatMessage } from "@/types/chat"

const at = (n: number) => `2026-01-01T00:00:${String(n).padStart(2, "0")}Z`
const msg = (n: number, more: Partial<ChatMessage> = {}) => ({ id: `m${n}`, body: `b${n}`, created_at: at(n), reactions: [], ...more }) as unknown as ChatMessage
const ids = (list: ChatMessage[]) => list.map((m) => m.id)

describe("a room's messages", () => {
  it("drop what was deleted while away, and keep what came after the page was asked for", () => {
    const now = [msg(1), msg(2), msg(3), msg(4)]
    const { messages } = mergeLatest(now, [msg(2), msg(3)], new Set(["m1", "m2", "m3"]), false)
    expect(ids(messages)).toEqual(["m1", "m2", "m3", "m4"])
    const gone = mergeLatest([msg(1), msg(2), msg(3)], [msg(1), msg(3)], new Set(["m1", "m2", "m3"]), true)
    expect(ids(gone.messages)).toEqual(["m1", "m3"])
  })

  it("let older pages go when too much was missed to join them up", () => {
    const { messages, keptOlder } = mergeLatest([msg(1), msg(2)], [msg(8), msg(9)], new Set(["m1", "m2"]), false)
    expect(ids(messages)).toEqual(["m8", "m9"])
    expect(keptOlder).toBe(false)
  })

  it("keep an edit that overtook the page", () => {
    const edited = msg(1, { body: "new", edited_at: at(9) } as Partial<ChatMessage>)
    expect(mergeLatest([edited], [msg(1)], new Set(["m1"]), true).messages[0].body).toBe("new")
  })

  it("lose a banned user's words, quotes and reactions", () => {
    const list = [
      msg(1),
      msg(2, { reply_to_message: { id: "m1" } } as Partial<ChatMessage>),
      msg(3, { reactions: [{ emote: "heart", count: 2, reacted: true }] } as Partial<ChatMessage>),
    ]
    const left = withoutPurged(list, ["m1"], [{ message_id: "m3", emote: "heart" }])
    expect(ids(left)).toEqual(["m2", "m3"])
    expect(left[0].reply_to_message).toBeNull()
    expect(left[1].reactions).toEqual([{ emote: "heart", count: 1, reacted: true }])
  })

  it("count reactions", () => {
    const one = withReaction([], "heart", "add", true)
    expect(one).toEqual([{ emote: "heart", count: 1, reacted: true }])
    expect(withReaction(one, "heart", "add")).toEqual([{ emote: "heart", count: 2, reacted: true }])
    expect(withReaction(one, "heart", "remove", true)).toEqual([])
  })
})
