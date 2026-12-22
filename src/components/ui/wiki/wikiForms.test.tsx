import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "@/lib/api"

const api = vi.hoisted(() => ({ apiPost: vi.fn(), apiGet: vi.fn(async () => ({})) }))
vi.mock("@/lib/api", async (real) => ({ ...(await real<object>()), ...api }))
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ session: { access_token: "t", user: { email: "e" } }, role: "editor", username: "writer", loading: false }) }))
vi.mock("@/hooks/useTurnstile", () => ({ useTurnstile: () => ({ token: "ts", containerRef: { current: null }, reset: vi.fn() }) }))
vi.mock("@tanstack/react-router", () => ({ Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>, useNavigate: () => vi.fn() }))
import { useStore } from "@/store"
import { WikiEditPage } from "./WikiEditPage"
import { WikiNewPage } from "./WikiNewPage"
import { WikiSubmitForm } from "./WikiSubmitPage"

const button = (name: RegExp) => screen.getByRole("button", { name })
const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } })
const editor = () => screen.getAllByRole("textbox").find((el) => el.tagName === "TEXTAREA" && !(el as HTMLTextAreaElement).readOnly) as HTMLTextAreaElement

const drafts = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith("wiki-"))

beforeEach(() => {
  localStorage.clear()
  api.apiPost.mockReset()
  useStore.setState({ contentIndex: {} })
})
afterEach(() => vi.unstubAllGlobals())

describe("a new article", () => {
  const start = () => {
    fireEvent.click(button(/^next/i))
    change(screen.getByRole("textbox"), "Humee")
    fireEvent.click(button(/^next/i))
  }

  it("survives going back to fix its title, and closing the page", () => {
    const view = render(<WikiNewPage />)
    start()
    change(editor(), editor().value + "\nA whole article.\n")
    fireEvent.click(button(/back/i))
    change(screen.getByRole("textbox"), "Hume")
    fireEvent.click(button(/^next/i))
    expect(editor().value).toContain("A whole article.")
    expect(editor().value).toContain('title: "Hume"')
    view.unmount()
    render(<WikiNewPage />)
    expect(editor().value).toContain("A whole article.")
    fireEvent.click(button(/start over/i))
    expect(drafts()).toEqual([])
  })

  it("leaves nothing behind if it's only the template", () => {
    const view = render(<WikiNewPage />)
    start()
    view.unmount()
    expect(drafts()).toEqual([])
  })
})

describe("an edit", () => {
  const serve = (text: string) => vi.stubGlobal("fetch", vi.fn(async () => new Response(text, { headers: { "content-type": "text/markdown" } })))
  const open = async (text = "one\n") => {
    serve(text)
    const view = render(<WikiEditPage slug="wiki/about" />)
    await waitFor(() => expect(editor()).toBeTruthy())
    return view
  }
  const summary = () => screen.getByPlaceholderText(/describe your changes/i)

  it("isn't lost when the page changed underneath it", async () => {
    await open()
    change(editor(), "one, better\n")
    change(summary(), "a fix")
    api.apiPost.mockRejectedValueOnce(new ApiError("changed", 409, { conflict: true, current: "one\ntwo\n" }))
    fireEvent.click(button(/submit/i))
    expect(await screen.findByRole("alert")).toHaveTextContent(/nothing was submitted/i)
    expect(api.apiPost.mock.calls[0][1]).toMatchObject({ base: "one\n", content: "one, better\n" })
    expect(editor().value).toBe("one, better\n")
    expect(button(/submit/i)).toBeDisabled()
    fireEvent.click(button(/up to date/i))
    change(editor(), "one, better\ntwo\n")
    api.apiPost.mockResolvedValueOnce({ prUrl: "https://github.test/1" })
    fireEvent.click(button(/submit/i))
    await waitFor(() => expect(api.apiPost.mock.calls[1]?.[1]).toMatchObject({ base: "one\ntwo\n", content: "one, better\ntwo\n" }))
    await waitFor(() => expect(drafts()).toEqual([]))
  })

  it("is still there next time, with the version it was made from", async () => {
    const view = await open()
    change(editor(), "one, better\n")
    view.unmount()
    await open("one\ntwo\n") // the page moved on meanwhile
    expect(editor().value).toBe("one, better\n")
    change(summary(), "a fix")
    api.apiPost.mockResolvedValueOnce({ prUrl: "https://github.test/1" })
    fireEvent.click(button(/submit/i))
    await waitFor(() => expect(api.apiPost.mock.calls[0]?.[1]).toMatchObject({ base: "one\n" }))
  })

  it("isn't overwritten when the content index arrives late", async () => {
    await open()
    change(editor(), "typing\n")
    serve("from somewhere else\n")
    act(() => useStore.setState({ contentIndex: { "wiki/about": { contentPath: "Wiki/About.md" } } as never }))
    await new Promise((r) => setTimeout(r, 20))
    expect(editor().value).toBe("typing\n")
  })
})

describe("a profile", () => {
  const KEY = "wiki-submit-draft"
  it("draft says its picture has to be attached again, rather than going without", () => {
    // What the old Save Draft left behind.
    localStorage.setItem(KEY, JSON.stringify({ name: "Someone", imageUrl: "data:image/png;base64,AAAA", imageFilename: "me.png" }))
    const view = render(<WikiSubmitForm />)
    expect(screen.getByLabelText(/^name/i)).toHaveValue("Someone")
    expect(screen.getByRole("status")).toHaveTextContent("me.png")
    view.unmount()
    expect(localStorage.getItem(KEY)).not.toContain("data:")
    expect(JSON.parse(localStorage.getItem(KEY)!).reattach).toBe("me.png")
  })

  it("is kept as it's typed, and leaving an empty form keeps nothing", () => {
    render(<WikiSubmitForm />).unmount()
    expect(drafts()).toEqual([])
    const view = render(<WikiSubmitForm />)
    change(screen.getByLabelText(/^name/i), "Someone")
    view.unmount()
    render(<WikiSubmitForm />)
    expect(screen.getByLabelText(/^name/i)).toHaveValue("Someone")
  })

  it("form's toolbar answers a click with no mouse press before it, as a keyboard gives", () => {
    render(<WikiSubmitForm />)
    change(screen.getByLabelText(/^name/i), "Someone")
    change(document.getElementById("username")!, "someone")
    for (let i = 0; i < 2; i++) fireEvent.click(button(/^next/i))
    const bold = screen.getAllByRole("button").find((b) => /bold/i.test(b.title || b.getAttribute("aria-label") || ""))!
    fireEvent.click(bold)
    expect(editor().value).toContain("**")
  })
})
