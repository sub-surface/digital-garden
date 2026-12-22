import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react"
import { subscribeRoom } from "@/lib/chatLive"
import { mergeLatest, withoutPurged, withReaction } from "@/lib/chatMessages"
import { apiGet } from "@/lib/api"
import type { ChatMessage } from "@/types/chat"

interface UseChatMessagesOpts {
  roomId: string
  accessToken: string
  currentUserId: string
  listRef?: React.RefObject<HTMLDivElement | null>
}

interface Page { messages: ChatMessage[]; has_more: boolean }

export function useChatMessages({ roomId, accessToken, currentUserId, listRef }: UseChatMessagesOpts) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loading, setLoading] = useState(true)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const loadingMoreRef = useRef(false)
  const prevScrollHeightRef = useRef(0)

  // Supabase renews the token every hour or so. Requests use the latest, but a
  // new one is no reason to fetch the room again and lose the reader's place.
  const token = useRef(accessToken)
  const shown = useRef(messages)
  useLayoutEffect(() => { token.current = accessToken; shown.current = messages })
  /** The room on screen: answers for one we've left are dropped. */
  const room = useRef<string | null>(null)
  /** Deleted while a page was on its way, so the page can't bring them back. */
  const gone = useRef(new Set<string>())

  /** Fetch the newest page and lay it over the list, without a loading state. */
  const catchUp = useCallback(async () => {
    const asked = new Set(shown.current.map((m) => m.id))
    const data = await apiGet<Page>(`/api/chat/messages?room=${roomId}&limit=50`, { token: token.current })
    if (room.current !== roomId) return
    const page = (data.messages ?? []).reverse().filter((m) => !gone.current.has(m.id))
    const whole = !data.has_more
    const { keptOlder } = mergeLatest(shown.current, page, asked, whole)
    setMessages((now) => mergeLatest(now, page, asked, whole).messages)
    if (!keptOlder) setHasMore(data.has_more ?? false)
  }, [roomId])

  const loadMore = useCallback(async () => {
    if (!hasMore || loadingMoreRef.current || messages.length === 0) return
    const oldest = messages[0].created_at
    loadingMoreRef.current = true
    prevScrollHeightRef.current = listRef?.current?.scrollHeight ?? 0
    setLoadingMore(true)
    try {
      const data = await apiGet<Page>(
        `/api/chat/messages?room=${roomId}&limit=50&before=${encodeURIComponent(oldest)}`,
        { token: token.current },
      )
      if (room.current !== roomId) return
      setMessages((prev) => {
        const have = new Set(prev.map((m) => m.id))
        return [...(data.messages ?? []).reverse().filter((m) => !have.has(m.id)), ...prev]
      })
      setHasMore(data.has_more ?? false)
    } catch {
      // Scrolling up again asks again.
      prevScrollHeightRef.current = 0
    } finally {
      setLoadingMore(false)
      loadingMoreRef.current = false
    }
  }, [hasMore, messages, roomId, listRef])

  // Fetch initial messages when room changes
  useEffect(() => {
    room.current = roomId
    gone.current = new Set()
    shown.current = []
    setMessages([])
    setHasMore(false)
    setLoading(true)
    catchUp()
      .catch((e) => console.warn("useChatMessages: could not load the room:", e))
      .finally(() => { if (room.current === roomId) setLoading(false) })
    return () => { room.current = null }
  }, [roomId, catchUp])

  // Live updates for this room (one shared socket; see lib/chatLive).
  useEffect(() => {
    return subscribeRoom(roomId, (e) => {
      switch (e.type) {
        case "message":
          setMessages((prev) => (prev.some((m) => m.id === e.message.id) ? prev : [...prev, e.message]))
          break
        case "edit":
          setMessages((prev) => prev.map((m) => (m.id === e.id ? { ...m, body: e.body, edited_at: e.edited_at } : m)))
          break
        case "delete":
          gone.current.add(e.id)
          setMessages((prev) => prev.filter((m) => m.id !== e.id))
          break
        case "purge":
          for (const id of e.ids) gone.current.add(id)
          setMessages((prev) => withoutPurged(prev, e.ids, e.reactions))
          break
        case "reaction":
          // Our own reactions are applied locally when we make them.
          if (e.user_id === currentUserId) break
          setMessages((prev) => prev.map((m) => (m.id === e.message_id ? { ...m, reactions: withReaction(m.reactions, e.emote, e.op) } : m)))
          break
        case "connected":
          // Whatever was said while the socket was down, or, the first time,
          // between the room loading and the socket opening.
          catchUp().catch((err) => console.warn("useChatMessages: catch-up failed:", err))
          break
      }
    })
  }, [roomId, currentUserId, catchUp])

  return {
    messages,
    setMessages,
    loading,
    hasMore,
    loadingMore,
    loadMore,
    prevScrollHeightRef,
  }
}
