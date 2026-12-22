import { renderHook, waitFor } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"

const api = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiDelete: vi.fn() }))
vi.mock("@/lib/api", async (real) => ({ ...(await real<object>()), ...api }))
const auth = vi.hoisted(() => ({ event: (_: string, __: unknown) => {} }))
const session = { user: { id: "u" }, access_token: "t" }
vi.mock("@/lib/supabase", () => {
  const client = { auth: {
    getSession: async () => ({ data: { session } }),
    onAuthStateChange: (fn: typeof auth.event) => { auth.event = fn; return { data: { subscription: { unsubscribe() {} } } } },
  } }
  return { whenSupabase: (fn: (c: unknown) => void) => { fn(client); return () => {} }, loadSupabase: async () => client, supabaseNow: () => client, authConfigured: true }
})
import { STORAGE_KEY, useBookmarks } from "./useBookmarks"

beforeEach(() => {
  localStorage.clear()
  api.apiGet.mockResolvedValue([])
  vi.spyOn(console, "warn").mockImplementation(() => undefined)
})

it("keeps this browser's bookmarks until the server has every one of them", async () => {
  const many = Array.from({ length: 450 }, (_, i) => ({ slug: `s${i}`, title: `t${i}`, addedAt: "2026-01-01T00:00:00Z" }))
  localStorage.setItem(STORAGE_KEY, JSON.stringify(many))

  api.apiPost.mockRejectedValue(new Error("down"))
  renderHook(() => useBookmarks())
  await waitFor(() => expect(api.apiPost).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 20))
  expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toHaveLength(450)

  api.apiPost.mockReset().mockResolvedValue({ ok: true })
  auth.event("TOKEN_REFRESHED", session)
  await waitFor(() => expect(localStorage.getItem(STORAGE_KEY)).toBeNull())
  const sent = api.apiPost.mock.calls.map(([, body]) => (body as { bookmarks: unknown[] }).bookmarks.length)
  expect(sent).toEqual([200, 200, 50])
})
