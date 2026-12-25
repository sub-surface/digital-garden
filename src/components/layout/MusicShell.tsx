import { useEffect } from "react"
import { RECORD_FACES, useStore } from "@/store"
import { MusicPlayer } from "@/components/ui/music/MusicPlayer"
import { useMusic } from "@/components/ui/music/MusicContext"
import styles from "./MusicShell.module.scss"

/**
 * music.subsurfaces.net: the turntable on its own (src/rooms, room "music").
 *
 * The garden opens it in a popup window ("its own window" on the player),
 * passing `?track=<slug>&t=<seconds>&play=1`, so listening can carry on after
 * the garden's tab is closed, which a Picture-in-Picture window can't do. No
 * background canvas, panels or bar: a small window that only plays records.
 */
export function MusicShell() {
  const { currentTrack } = useMusic()
  const face = useStore((s) => s.recordFace)

  useEffect(() => {
    useStore.getState().setMusic("player")
  }, [])

  useEffect(() => {
    document.title = currentTrack ? `${currentTrack.title} · turntable` : "turntable · subsurfaces"
  }, [currentTrack])

  return (
    <div className={styles.shell} data-testid="music-shell">
      <main id="main-content" tabIndex={-1} className={styles.main}>
        <MusicPlayer standalone />
      </main>
      <footer className={styles.footer}>
        <span role="radiogroup" aria-label="Record face">
          {RECORD_FACES.map((f) => (
            <button key={f.value} role="radio" aria-checked={face === f.value} title={f.about} onClick={() => useStore.getState().setRecordFace(f.value)}>
              {f.label.toLowerCase()}
            </button>
          ))}
        </span>
        <a href="https://subsurfaces.net" target="_blank" rel="noopener">subsurfaces.net</a>
      </footer>
    </div>
  )
}
