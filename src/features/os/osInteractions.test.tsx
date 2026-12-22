import { useState } from "react"
import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ProgramBoundary, WindowHost } from "./Desktop"
import { ExplorerApp, MediaPaneApp, MediaPlayerApp, NotepadApp, TaskManagerApp } from "./apps"
import { useUnsaved } from "@/rooms/programHost"
import { PaintApp } from "./Paint"
import { PetriApp, usePetriStore } from "./Petri"
import { MediaVisualizer } from "./media/MediaVisualizer"
import { createPaintDocument, parsePaintDocument, serializePaintDocument } from "./paintModel"
import { createPetri } from "./petriModel"
import { useOS, useOSFiles, useOSMedia, useOSSettings } from "./osStore"
import { MenuRow } from "./Taskbar"
import { useOSLinks } from "./useOSLinks"

const useMusicMock = vi.hoisted(() => vi.fn())
vi.mock("@/components/ui/music/MusicContext", () => ({ useMusic: useMusicMock, useMusicClock: () => useMusicMock() }))

function LinkHarness({ openSlug }: { openSlug: (slug: string) => void }) {
  useOSLinks(openSlug)
  return (
    <nav>
      <a href="/">Home</a>
      <a href="/notes/hello">Hello</a>
    </nav>
  )
}

function BrokenProgram(): never {
  throw new Error("test program failure")
}

function SubmenuHarness() {
  const [open, setOpen] = useState(false)
  return (
    <MenuRow
      label="Programs"
      icon="app"
      submenu
      onEnter={() => setOpen(true)}
      flyout={open ? <span>Program list</span> : null}
    />
  )
}

describe("OS interactions", () => {
  beforeEach(() => {
    useOS.setState(useOS.getInitialState(), true)
    useOSFiles.setState(useOSFiles.getInitialState(), true)
    useOSMedia.setState(useOSMedia.getInitialState(), true)
    usePetriStore.setState(usePetriStore.getInitialState(), true)
    useOSSettings.setState({ soundEnabled: false })
    useMusicMock.mockReturnValue({
      tracks: [
        { slug: "alpha", title: "Alpha", artist: "One", audio: "", cover: "", duration: 65 },
        { slug: "beta", title: "Beta", artist: "Two", audio: "", cover: "", duration: 130 },
      ],
      currentTrackIndex: 0,
      currentTrack: { slug: "alpha", title: "Alpha", artist: "One", audio: "", cover: "", duration: 65 },
      isPlaying: true,
      currentTime: 12,
      duration: 65,
      volume: .5,
      playTrack: vi.fn(),
      togglePlay: vi.fn(),
      stop: vi.fn(),
      nextTrack: vi.fn(),
      prevTrack: vi.fn(),
      seek: vi.fn(),
      setVolume: vi.fn(),
      analyser: null,
      effectsInput: null,
      repeatMode: "all",
      setRepeatMode: vi.fn(),
      queue: ["alpha", "alpha"],
      setQueue: vi.fn(),
      queueIndex: 0,
      setQueueIndex: vi.fn(),
      eqEnabled: false,
      setEqEnabled: vi.fn(),
      eqGains: [0, 0, 0, 0, 0],
      setEqGain: vi.fn(),
      setEqGains: vi.fn(),
      highpassHz: 20,
      setHighpassHz: vi.fn(),
      lowpassHz: 20_000,
      setLowpassHz: vi.fn(),
      resetEqualizer: vi.fn(),
      crossfadeSeconds: 4,
      setCrossfadeSeconds: vi.fn(),
      isCrossfading: false,
    })
  })

  it("keeps an application crash inside its window and lets the window close", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    useOS.getState().openWindow({ appId: "broken", title: "Broken Program", silent: true })
    const windowId = useOS.getState().windows[0].id

    render(
      <div>
        <span>Desktop still alive</span>
        <ProgramBoundary appId="broken" title="Broken Program" windowId={windowId}>
          <BrokenProgram />
        </ProgramBoundary>
      </div>,
    )

    expect(screen.getByText("Desktop still alive")).toBeInTheDocument()
    expect(screen.getByRole("alert")).toHaveTextContent("test program failure")
    await userEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(useOS.getState().windows).toHaveLength(0)
  })

  it("asks before closing a window with unsaved work, and not once it's saved", () => {
    const Program = ({ dirty }: { dirty: boolean }) => { useUnsaved(dirty ? "Lose it?" : null); return null }
    useOS.getState().openWindow({ appId: "paint", title: "Paint", silent: true })
    const { id } = useOS.getState().windows[0]
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false)
    const view = render(<WindowHost windowId={id}><Program dirty /></WindowHost>)
    useOS.getState().requestClose(id)
    expect(ask).toHaveBeenCalledWith("Lose it?")
    expect(useOS.getState().windows).toHaveLength(1)
    const leaving = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(true)

    view.rerender(<WindowHost windowId={id}><Program dirty={false} /></WindowHost>)
    ask.mockClear()
    useOS.getState().requestClose(id)
    expect(ask).not.toHaveBeenCalled()
    expect(useOS.getState().windows).toHaveLength(0)
  })

  it("doesn't rename a file to half a name while it's being typed", () => {
    vi.useFakeTimers()
    try {
      const fileId = useOSFiles.getState().createFile("first.txt", "text")
      useOS.getState().openWindow({ appId: "notepad", args: { fileId }, title: "Notepad", silent: true })
      const { id } = useOS.getState().windows[0]
      const saved = () => useOSFiles.getState().files.find((f) => f.id === fileId)!
      render(<NotepadApp args={{ fileId }} windowId={id} />)
      const name = screen.getByDisplayValue("first.txt")
      fireEvent.change(name, { target: { value: "se" } })
      fireEvent.change(screen.getByDisplayValue("text"), { target: { value: "text, more" } })
      act(() => { vi.advanceTimersByTime(1000) })
      expect(saved()).toMatchObject({ name: "first.txt", content: "text, more" })
      expect(name).toHaveValue("se") // the save didn't take it back either
      fireEvent.change(name, { target: { value: "second.txt" } })
      fireEvent.blur(name)
      expect(saved().name).toBe("second.txt")
    } finally {
      vi.useRealTimers()
    }
  })

  it("takes in files another tab saved instead of erasing them", async () => {
    const mine = useOSFiles.getState().createFile("mine.txt", "a")
    const key = "subsurfaces95-files"
    const both = JSON.parse(localStorage.getItem(key)!)
    both.state.files.push({ ...both.state.files.find((f: { id: string }) => f.id === mine), id: "theirs", name: "theirs.txt" })
    localStorage.setItem(key, JSON.stringify(both))
    window.dispatchEvent(new StorageEvent("storage", { key, newValue: localStorage.getItem(key) }))
    await vi.waitFor(() => expect(useOSFiles.getState().files.map((f) => f.name)).toEqual(expect.arrayContaining(["mine.txt", "theirs.txt"])))
    useOSFiles.getState().saveFile(mine, "b")
    expect(localStorage.getItem(key)).toContain("theirs.txt")
  })

  it("intercepts both the machine root and nested same-origin links", async () => {
    const openSlug = vi.fn()
    render(<LinkHarness openSlug={openSlug} />)

    await userEvent.click(screen.getByRole("link", { name: "Home" }))
    await userEvent.click(screen.getByRole("link", { name: "Hello" }))

    expect(openSlug).toHaveBeenNthCalledWith(1, "index")
    expect(openSlug).toHaveBeenNthCalledWith(2, "notes/hello")
  })

  it("restores a minimized task when Task Manager switches to it", () => {
    useOS.getState().openWindow({ appId: "taskmgr", title: "Task Manager", silent: true })
    useOS.getState().openWindow({ appId: "browser", args: { slug: "hello" }, title: "Hello", silent: true })
    const target = useOS.getState().windows.find((win) => win.title === "Hello")!
    useOS.getState().toggleMinimize(target.id)

    render(<TaskManagerApp args={{}} windowId={useOS.getState().windows[0].id} />)
    fireEvent.doubleClick(screen.getByText("Hello").closest("tr")!)

    const restored = useOS.getState().windows.find((win) => win.id === target.id)!
    expect(restored.state).toBe("normal")
    expect(restored.z).toBe(useOS.getState().nextZ - 1)
  })

  it("deduplicates an existing local file while blank Notepads remain multi-instance", () => {
    const file = { appId: "notepad", args: { fileId: "file-1" }, title: "Notes — Notepad", silent: true }
    useOS.getState().openWindow(file)
    useOS.getState().openWindow(file)
    expect(useOS.getState().windows).toHaveLength(1)

    useOS.getState().openWindow({ appId: "notepad", title: "Untitled — Notepad", multiInstance: true, silent: true })
    useOS.getState().openWindow({ appId: "notepad", title: "Untitled — Notepad", multiInstance: true, silent: true })
    expect(useOS.getState().windows).toHaveLength(3)
  })

  it("opens Start submenus for keyboard focus as well as pointer hover", () => {
    render(<SubmenuHarness />)
    const programs = screen.getByRole("button", { name: "Programs" })

    fireEvent.focus(programs)

    expect(programs).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Program list")).toBeInTheDocument()
  })

  it("reorders duplicate queue entries and saves them intact as a mix", async () => {
    const music = useMusicMock()
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    render(<MediaPlayerApp />)

    await userEvent.click(screen.getByRole("tab", { name: "QUEUE 2" }))
    await userEvent.click(screen.getAllByRole("button", { name: "Move down" })[0])

    expect(music.setQueue).toHaveBeenCalledWith(["alpha", "alpha"])
    expect(music.setQueueIndex).toHaveBeenCalledWith(1)

    await userEvent.click(screen.getByRole("tab", { name: "MIXES 0" }))
    await userEvent.click(screen.getByRole("button", { name: "SAVE QUEUE" }))
    expect(useOSMedia.getState().savedPlaylists.Mixtape).toEqual(["alpha", "alpha"])
  })

  it("opens one synchronized auxiliary window for each media pane", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    render(<MediaPlayerApp />)

    await userEvent.click(screen.getByTitle("Open detachable equalizer"))
    await userEvent.click(screen.getByTitle("Open detachable visualizer"))
    await userEvent.click(screen.getByTitle("Open detachable playlist"))
    await userEvent.click(screen.getByTitle("Open detachable equalizer"))

    expect(useOS.getState().windows.map((win) => win.args.pane)).toEqual([
      "equalizer",
      "visualizer",
      "playlist",
    ])
  })

  it("drives shared EQ, crossfade, and skin state from the detached rack", async () => {
    const music = useMusicMock()
    render(<MediaPaneApp args={{ pane: "equalizer" }} windowId="eq-test" />)

    await userEvent.click(screen.getByRole("button", { name: "BYPASS" }))
    await userEvent.selectOptions(screen.getByLabelText("Equalizer preset"), "Bass lift")
    fireEvent.change(screen.getByLabelText("Crossfade seconds"), { target: { value: "6" } })
    await userEvent.selectOptions(screen.getByLabelText("Detached pane skin"), "amber")

    expect(music.setEqEnabled).toHaveBeenCalledWith(true)
    expect(music.setEqGains).toHaveBeenCalledWith([6, 4, 1, -1, -2])
    expect(music.setCrossfadeSeconds).toHaveBeenCalledWith(6)
    expect(useOSMedia.getState().skin).toBe("amber")
  })

  it("loads the WebGL visual engine only when a WebGL mode is selected", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    render(<MediaVisualizer analyser={null} mode="feedback" skin="classic" />)

    expect(await screen.findByText("WEBGL2 UNAVAILABLE")).toBeInTheDocument()
  })

  it("releases its WebGL context instead of leaving it attached to a dead canvas", async () => {
    const loseContext = vi.fn()
    const gl = {
      createProgram: () => null,
      getExtension: (name: string) => (name === "WEBGL_lose_context" ? { loseContext } : null),
    }
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(gl as unknown as RenderingContext)
    const { container, unmount } = render(<MediaVisualizer analyser={null} mode="feedback" skin="classic" />)

    expect(await screen.findByText("WEBGL SHADER FAILED")).toBeInTheDocument()
    expect(loseContext).toHaveBeenCalled()
    expect(container.querySelector("canvas")).toBeNull()
    unmount()
  })

  it("saves a Paint project as a visible local pixel picture", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null)
    useOS.getState().openWindow({ appId: "paint", args: {}, title: "Untitled.pxl — Paint", multiInstance: true, silent: true })
    const windowId = useOS.getState().windows[0].id
    render(<PaintApp args={{}} windowId={windowId} />)

    const name = screen.getByRole("textbox", { name: "Picture name" })
    await userEvent.clear(name)
    await userEvent.type(name, "Tiny Mote")
    await userEvent.click(screen.getByRole("button", { name: "Save" }))

    const picture = useOSFiles.getState().files.find((file) => file.name === "Tiny Mote.pxl")
    expect(picture?.folder).toBe("Pictures")
    expect(parsePaintDocument(picture?.content).pixels).toHaveLength(32 * 24)
    expect(screen.getByRole("status")).toHaveTextContent("H:\\MY DOCUMENTS\\Pictures\\Tiny Mote.pxl")
    expect(useOS.getState().windows[0].args.fileId).toBe(picture?.id)

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "New picture size" }), "16x16")
    expect(useOS.getState().windows[0].args.fileId).toBeUndefined()
    expect(useOS.getState().windows[0].title).toBe("Untitled.pxl — Paint")
  })

  it("opens .pxl files from My Documents in Paint", async () => {
    const content = serializePaintDocument(createPaintDocument(16, 16))
    useOSFiles.getState().createFile("Mote.pxl", content, "Pictures")
    useOSSettings.setState({ doubleClickToOpen: false })
    render(<ExplorerApp args={{ drive: "home", folder: "Pictures" }} windowId="explorer-test" />)

    await userEvent.click(screen.getByText("Mote.pxl"))

    expect(useOS.getState().windows).toHaveLength(1)
    expect(useOS.getState().windows[0]).toMatchObject({ appId: "paint", title: "Mote.pxl — Paint" })
  })

  it("lets Petri react to care, names, and the shared music session", async () => {
    usePetriStore.setState({ pet: createPetri(Date.now(), 7) })
    render(<PetriApp args={{}} windowId="petri-test" />)

    expect(screen.getByText("♫ dancing to Alpha")).toBeInTheDocument()
    const fullness = usePetriStore.getState().pet.needs.fullness
    await userEvent.click(screen.getByRole("button", { name: /Feed/ }))
    expect(usePetriStore.getState().pet.needs.fullness).toBeGreaterThan(fullness)
    expect(screen.getByText("a perfect little crumb. no notes.")).toBeInTheDocument()

    const name = screen.getByRole("textbox", { name: "Pet name" })
    await userEvent.clear(name)
    await userEvent.type(name, "Pip")
    fireEvent.blur(name)
    expect(usePetriStore.getState().pet.name).toBe("Pip")
  })
})
