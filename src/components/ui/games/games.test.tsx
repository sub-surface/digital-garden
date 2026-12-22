import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const bot = vi.hoisted(() => ({ r: 0 }))
vi.mock("@/lib/hexo", async (real) => ({
  ...(await real<typeof import("@/lib/hexo")>()),
  // A bot that plays somewhere harmless: down a column of its own, with gaps.
  botMove: () => ({ q: -6, r: 2 * (bot.r++ % 6) - 5 }),
}))
import { HexMinesPage } from "./HexMinesPage"
import { HexoPage } from "./HexoPage"
import { EnclosurePage } from "./EnclosurePage"

beforeEach(() => { localStorage.clear(); bot.r = 0; vi.useFakeTimers() })
afterEach(() => vi.useRealTimers())
const press = (el: Element, ...keys: string[]) => { for (const key of keys) fireEvent.keyDown(el, { key }) }
const focused = () => document.activeElement as Element

describe("Hex Mines", () => {
  it("doesn't start on a flagged cell with no mines laid", () => {
    render(<HexMinesPage />)
    const start = screen.getByRole("button", { name: "hidden, row 0, column 0" })
    fireEvent.contextMenu(start)
    fireEvent.click(start)
    expect(screen.getByRole("button", { name: "flagged, row 0, column 0" })).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "hidden, row 0, column 1" }))
    expect(screen.getAllByRole("button", { name: /^(clear|\d)/ }).length).toBeGreaterThan(0)
  })

  it("plays by keyboard", () => {
    render(<HexMinesPage />)
    act(() => (screen.getByRole("button", { name: "hidden, row 0, column 0" }) as unknown as SVGElement).focus())
    press(focused(), "ArrowRight", "f")
    expect(focused()).toHaveAccessibleName("flagged, row 0, column 1")
    press(focused(), "Enter")
    expect(focused()).toHaveAccessibleName("flagged, row 0, column 1")
    press(focused(), "f", "Enter")
    expect(focused()).toHaveAccessibleName(/^(clear|\d), row 0, column 1/)
  })
})

describe("HeXO", () => {
  it("is won by keyboard, and counted once however often the end is replayed", () => {
    render(<HexoPage />)
    const board = screen.getByRole("application", { name: /HeXO/ })
    const wait = () => { for (let i = 0; i < 8; i++) act(() => { vi.advanceTimersByTime(700) }) }
    const record = () => localStorage.getItem("hexo:record")
    press(board, "ArrowRight", "Enter") // the first arrow only shows the cursor
    for (let turn = 0; turn < 2; turn++) { wait(); press(board, "ArrowRight", "Enter", "ArrowRight", "Enter") }
    wait()
    expect(record()).toBeNull()
    press(board, "ArrowRight", "Enter")
    expect(record()).toBe("1-0")
    fireEvent.keyDown(window, { key: "u" })
    press(board, "Enter")
    wait()
    expect(record()).toBe("1-0")
  })
})

describe("Enclosure", () => {
  it("draws a wall by keyboard", () => {
    const { container } = render(<EnclosurePage />)
    fireEvent.click(screen.getByRole("button", { name: "Two players" }))
    const board = screen.getByRole("application", { name: /Enclosure/ })
    const undo = screen.getByTitle(/Take back your last wall/)
    expect(undo).toBeDisabled()
    press(board, "ArrowRight", "Enter")
    expect(container.textContent).toContain("picked up")
    for (const [there, back] of [["ArrowRight", "ArrowLeft"], ["ArrowLeft", "ArrowRight"], ["ArrowUp", "ArrowDown"], ["ArrowDown", "ArrowUp"]]) {
      if (!(undo as HTMLButtonElement).disabled) break
      press(board, there, "Enter")
      if ((undo as HTMLButtonElement).disabled) { press(board, "Escape", back, "Enter") }
    }
    expect(undo).toBeEnabled()
  })
})
