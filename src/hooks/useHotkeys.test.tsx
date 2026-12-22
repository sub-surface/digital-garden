import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"

vi.mock("@/components/ui/music/MusicContext", () => ({ useMusic: () => ({ togglePlay: vi.fn() }) }))
vi.mock("@/hooks/useRandomNote", () => ({ useRandomNote: () => vi.fn() }))
vi.mock("@/hooks/useShell", () => ({ useShell: () => "main" }))
import { useStore } from "@/store"
import { useHotkeys } from "./useHotkeys"

function Page({ onKeyDown }: { onKeyDown?: (e: React.KeyboardEvent) => void }) {
  useHotkeys()
  return <div tabIndex={0} data-testid="here" onKeyDown={onKeyDown} />
}
beforeEach(() => useStore.setState(useStore.getInitialState(), true))

it("leaves a key alone when whatever has the focus used it", () => {
  const view = render(<Page onKeyDown={(e) => e.preventDefault()} />)
  fireEvent.keyDown(screen.getByTestId("here"), { key: "k", ctrlKey: true })
  fireEvent.keyDown(screen.getByTestId("here"), { key: "f" })
  expect(useStore.getState()).toMatchObject({ dock: null, isReaderMode: false })
  view.rerender(<Page />)
  fireEvent.keyDown(screen.getByTestId("here"), { key: "k", ctrlKey: true })
  expect(useStore.getState().dock).toBe("prompt")
})
