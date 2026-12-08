import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { useStore, type DockTab } from "@/store"
import { useShell } from "@/hooks/useShell"
import { usePhoneViewport } from "@/hooks/usePhoneViewport"
import { Terminal } from "@/features/terminal/Terminal"
import { DockChat } from "./DockChat"
import styles from "./Dock.module.scss"

const MIN_WIDTH = 300
const MAX_WIDTH = 640

/**
 * The dock: one right-hand panel for the prompt, philchat and (on the
 * garden, on desktop) the turntable.
 *
 * It replaced five surfaces that each did part of this: the search overlay,
 * the command palette, the `?` cheat sheet, the Ctrl+P MS-DOS window and the
 * wiki's SideChat. It pushes the page over rather than covering it (via
 * --dock-width, read by the shells and QuickControls), so you can read a note
 * and talk to it at once. On phones it is a full-screen sheet.
 *
 * Once opened it stays mounted while closed, so the prompt keeps its
 * scrollback; the chat tab unmounts when you leave it, closing its socket.
 */
export function Dock() {
  const tab = useStore((s) => s.dock)
  const openDock = useStore((s) => s.openDock)
  const closeDock = useStore((s) => s.closeDock)
  const width = useStore((s) => s.dockWidth)
  const setWidth = useStore((s) => s.setDockWidth)
  const shell = useShell()
  const isPhone = usePhoneViewport()
  const navigate = useNavigate()
  const [resizing, setResizing] = useState(false)
  const panelRef = useRef<HTMLElement>(null)
  const restoreFocus = useRef<HTMLElement | null>(null)

  const chatAvailable = shell !== "chat"
  // The turntable docks on the garden's desktop; phones keep it floating
  // above the bar, and a reader can drag it out to float (then the tab goes).
  // MusicPlayer portals itself into #dock-music.
  const musicPlace = useStore((s) => s.musicPlace)
  const musicAvailable = shell === "main" && !isPhone && musicPlace === "dock"

  // Push the page over by the dock's width (not on phones: there it covers).
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty("--dock-width", tab && !isPhone ? `${width}px` : "0px")
    if (tab) root.dataset.dock = tab
    else delete root.dataset.dock
    return () => {
      root.style.removeProperty("--dock-width")
      delete root.dataset.dock
    }
  }, [tab, width, isPhone])

  // Phones and the on-screen keyboard. `interactive-widget=resizes-content`
  // (index.html) makes Chromium and Firefox shrink the layout viewport, so the
  // bottom:0 sheet already sits on the keyboard. iOS Safari ignores it and lets
  // the keyboard cover the layout viewport. This handles only that remainder:
  // lift the sheet by however far the keyboard overlaps it (0 wherever the
  // browser has already resized). Setting a height from visualViewport instead
  // misfired with bottom address bars (Vivaldi), leaving a gap or an overlap.
  const [keyboardInset, setKeyboardInset] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!isPhone || !tab || !vv) {
      setKeyboardInset(0)
      return
    }
    const update = () => setKeyboardInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    update()
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
    return () => {
      vv.removeEventListener("resize", update)
      vv.removeEventListener("scroll", update)
    }
  }, [isPhone, tab])

  // Return focus to wherever it was when the dock opened.
  useEffect(() => {
    if (tab) {
      if (!panelRef.current?.contains(document.activeElement)) {
        restoreFocus.current = document.activeElement as HTMLElement | null
      }
      return
    }
    const target = restoreFocus.current
    restoreFocus.current = null
    if (target?.isConnected && panelRef.current?.contains(document.activeElement)) target.focus({ preventScroll: true })
  }, [tab])

  const onOpen = useCallback(
    (slug: string) => {
      if (shell === "chat") {
        window.open(`https://subsurfaces.net/${slug}`, "_blank", "noopener")
        return
      }
      navigate({ to: "/$", params: { _splat: slug } })
      if (isPhone) closeDock()
    },
    [shell, navigate, isPhone, closeDock],
  )

  const onResizeStart = (e: React.PointerEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = width
    let next = width
    setResizing(true)
    // During the drag, write the CSS variable and the panel width directly;
    // the store (which persists to localStorage) is written once, on release.
    const move = (ev: PointerEvent) => {
      next = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, startWidth + startX - ev.clientX))
      document.documentElement.style.setProperty("--dock-width", `${next}px`)
      if (panelRef.current) panelRef.current.style.width = `${next}px`
    }
    const up = () => {
      setWidth(next)
      setResizing(false)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  const tabs: { id: DockTab; label: string }[] = [
    { id: "prompt", label: "prompt" },
    ...(chatAvailable ? [{ id: "chat" as const, label: "philchat" }] : []),
    ...(musicAvailable ? [{ id: "music" as const, label: "turntable" }] : []),
  ]

  return (
    <aside
      ref={panelRef}
      className={styles.dock}
      style={isPhone ? (keyboardInset ? { bottom: keyboardInset } : undefined) : { width }}
      hidden={!tab}
      aria-label="Dock"
      data-panel-ignore
      data-reader-keep
      data-resizing={resizing || undefined}
    >
      {!isPhone && (
        <div
          className={styles.resizeHandle}
          onPointerDown={onResizeStart}
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize dock"
        />
      )}
      <div className={styles.column}>
        <header className={styles.bar}>
          <div className={styles.tabs} role="tablist" aria-label="Dock">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={styles.tab}
                onClick={() => openDock(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className={styles.keyHint}>Ctrl P</span>
          <button type="button" className={styles.close} onClick={closeDock} aria-label="Close dock" title="Close (Esc)">
            ×
          </button>
        </header>

        <div className={styles.pane} hidden={tab !== "prompt"} role="tabpanel" aria-label="Prompt">
          <Terminal surface="dock" onOpen={onOpen} onClose={closeDock} active={tab === "prompt"} />
        </div>
        {musicAvailable && (
          <div id="dock-music" className={`${styles.pane} ${styles.musicPane}`} hidden={tab !== "music"} role="tabpanel" aria-label="Turntable" />
        )}
        {tab === "chat" && chatAvailable && (
          <div className={styles.pane} role="tabpanel" aria-label="philchat">
            <DockChat />
          </div>
        )}
      </div>
    </aside>
  )
}
