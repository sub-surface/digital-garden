import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { ApiError } from "@/lib/api"
import { scaffoldDaily, serializeDaily } from "@/lib/daily-source"

const api = vi.hoisted(() => ({ apiGet: vi.fn(), apiPost: vi.fn(), apiPut: vi.fn(), apiDelete: vi.fn() }))
vi.mock("@/lib/api", async (real) => ({ ...(await real<object>()), ...api }))
import { useDailyDraft } from "./useDailyDraft"

const DAY = "2026-12-20"
const text = (body: string, day = DAY) => serializeDaily({ ...scaffoldDaily(day, "x"), body })
const at = (n: number) => `2026-12-20T10:00:0${n}.000Z`
const draft = (body: string, n: number, day = DAY) => ({ iso: day, source: text(body, day), base_sha: null, media: [], updated_at: at(n), committed_at: null, committed_sha: null })
const refusal = (body: string, n: number) => new ApiError("moved", 409, { conflict: true, draft: draft(body, n) })

const type = (r: { current: ReturnType<typeof useDailyDraft> }, body: string) => act(() => r.current.update((d) => ({ ...d, body })))
const puts = () => api.apiPut.mock.calls.map(([path, body]) => ({ path: path as string, ...(body as { source: string; seen: string | null; replace: boolean }) }))
const open = (day = DAY, token = "t1") => renderHook(({ iso, token }) => useDailyDraft(iso, token), { initialProps: { iso: day, token } })

beforeEach(() => {
  localStorage.clear()
  for (const fn of Object.values(api)) fn.mockReset()
  api.apiGet.mockImplementation(async (path: string) => ({ iso: path.slice(-10), slug: "", draft: path.endsWith(DAY) ? draft("one\n", 1) : null, repo: null }))
  api.apiPut.mockResolvedValue({ updated_at: at(5) })
})
afterEach(() => vi.useRealTimers())

it("doesn't reload the day when the sign-in token is renewed", async () => {
  const { result, rerender } = open()
  await waitFor(() => expect(result.current.state).toBe("saved"))
  type(result, "one\n\nhalf a tho")
  rerender({ iso: DAY, token: "t2" })
  expect(api.apiGet).toHaveBeenCalledTimes(1)
  expect(result.current.doc?.body).toContain("half a tho")
  await act(() => result.current.save())
  expect(api.apiPut.mock.calls[0][2]).toEqual({ token: "t2" })
})

it("folds in a jot made elsewhere, and saves over that", async () => {
  const { result } = open()
  await waitFor(() => expect(result.current.state).toBe("saved"))
  api.apiPut.mockRejectedValueOnce(refusal("one\n\na jot\n", 3))
  type(result, "one, longer\n")
  await act(() => result.current.save())
  expect(result.current.conflict).toBeNull()
  expect(result.current.doc?.body).toMatch(/^one, longer\s+a jot/)
  await act(() => result.current.save())
  expect(puts()[1]).toMatchObject({ seen: at(3) })
})

it("stops saving when the draft was edited elsewhere, until the writer chooses", async () => {
  const { result } = open()
  await waitFor(() => expect(result.current.state).toBe("saved"))
  api.apiPut.mockRejectedValueOnce(refusal("something else\n", 3))
  type(result, "mine\n")
  await act(() => result.current.save())
  expect(result.current.conflict?.reason).toBe("draft")
  type(result, "mine, still\n")
  await act(() => result.current.save())
  expect(puts()).toHaveLength(1)
  await expect(result.current.commit()).rejects.toThrow(/nothing was committed/i)
  act(() => result.current.resolveConflict("mine"))
  await waitFor(() => expect(puts()).toHaveLength(2))
  expect(puts()[1]).toMatchObject({ seen: at(3), replace: true })
  expect(puts()[1].source).toContain("mine, still")
})

it("sends nothing until it has read the server's draft", async () => {
  localStorage.setItem(`write:buffer:${DAY}`, JSON.stringify({ source: text("offline\n"), at: 1, baseSha: null, seen: at(1) }))
  api.apiGet.mockRejectedValueOnce(new TypeError("offline"))
  const { result } = open()
  await waitFor(() => expect(result.current.state).toBe("offline"))
  type(result, "offline, more\n")
  await act(() => result.current.save())
  expect(puts()).toHaveLength(0)
  // Back online, and the draft is a newer one than this was written over.
  api.apiGet.mockResolvedValue({ iso: DAY, slug: "", draft: draft("newer\n", 4), repo: null })
  act(() => { window.dispatchEvent(new Event("online")) })
  await waitFor(() => expect(result.current.conflict?.reason).toBe("draft"))
  expect(result.current.doc?.body).toContain("offline, more")
  expect(puts()).toHaveLength(0)
})

it("keeps one day's commit off the next day", async () => {
  const { result, rerender } = open()
  await waitFor(() => expect(result.current.state).toBe("saved"))
  let land = (_: unknown) => {}
  api.apiPost.mockReturnValue(new Promise((r) => { land = r }))
  let done: Promise<unknown> = Promise.resolve()
  await act(async () => { done = result.current.commit(); await Promise.resolve() })
  await waitFor(() => expect(api.apiPost).toHaveBeenCalled())
  rerender({ iso: "2026-12-21", token: "t1" })
  await waitFor(() => expect(result.current.state).toBe("saved"))
  await act(async () => { land({ commit: "c", url: "", sha: "f".repeat(40), committed_at: at(6), updated_at: at(6), images: [], held: [] }); await done })
  expect(result.current.committedAt).toBeNull()
  type(result, "tomorrow\n")
  await act(() => result.current.save())
  expect(puts().at(-1)).toMatchObject({ path: "/api/write/day/2026-12-21", baseSha: null })
})
