import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useStore } from "@/store"
import { useMusic, useMusicClock } from "./MusicContext"
import { usePopoutPlayer } from "./usePopoutPlayer"
import { usePhoneViewport } from "@/hooks/usePhoneViewport"
import { Sleeve } from "./Sleeve"
import { engage, groovesFor, onGrooves, prewarmScratch, trackKey, type Platter } from "@/lib/scratchEngine"
import { ARM, FACES, armAngle, drawFace, grooveRadius, progressAt, turnSeconds } from "./record"
import type { Grooves } from "@/lib/grooves"
import markBare from "./brand/mark-bare.svg"
import markRing from "./brand/mark-primary.svg"
import { playNeedleDrop } from "./vinylSounds"
import { DeckStrip } from "./DeckStrip"
import { roomUrl } from "@/rooms"
import styles from "./MusicPlayer.module.scss"

/**
 * The turntable. On desktop it lives in the dock, as its "turntable" tab
 * (portalled into #dock-music); on phones it floats above the PhoneBar; popped
 * out, it fills its own Picture-in-Picture window. Turning the record over
 * ("sleeve") shows the back: details, liner notes, where the garden mentions it.
 */
/** Width of the floating card (desktop, dragged out of the dock). */
const FLOAT_W = 240
const EDGE = 8

function clampFloat(x: number, y: number): { x: number; y: number } {
  return {
    x: Math.round(Math.min(Math.max(EDGE, x), window.innerWidth - FLOAT_W - EDGE)),
    y: Math.round(Math.min(Math.max(EDGE, y), window.innerHeight - 96)),
  }
}

/**
 * `standalone`: the whole page is the turntable (the music room on
 * music.subsurfaces.net), so it is always open and never docks or floats.
 */
export function MusicPlayer({ standalone = false }: { standalone?: boolean }) {
  const isExpanded = useStore((s) => s.music === "player") || standalone
  const dock = useStore((s) => s.dock)
  const place = useStore((s) => s.musicPlace)
  const floatPos = useStore((s) => s.musicFloatPos)
  const isPhone = usePhoneViewport()
  // Which record is turned over: a new track always comes up face up.
  const [flippedSlug, setFlippedSlug] = useState<string | null>(null)
  const isPlaylistOpen = useStore((s) => s.isPlaylistExpanded)
  const setIsPlaylistOpen = useStore((s) => s.setIsPlaylistExpanded)

  const {
    tracks,
    currentTrackIndex,
    isPlaying,
    volume,
    playTrack,
    togglePlay,
    nextTrack,
    prevTrack,
    setVolume,
    seek,
    currentTrack,
    analyser,
    audioRef,
    effectsInput,
    playbackRate,
  } = useMusic()
  const { currentTime, duration } = useMusicClock()
  const playingRef = useRef(isPlaying)
  playingRef.current = isPlaying

  const face = useStore((s) => s.recordFace)
  const turn = turnSeconds(face, currentTrack?.bpm)

  // The grooves, read from the track once the platter has decoded it (prewarm,
  // below) and drawn for the chosen face. The canvas can remount (dock ↔ float
  // ↔ pop-out), so it's a callback ref with its own ResizeObserver; a dock being
  // dragged wider stretches the drawing and redraws it once it stops.
  const audioKey = currentTrack?.audio ? trackKey(currentTrack.audio) : ""
  const [grooves, setGrooves] = useState<Grooves | undefined>(undefined)
  useEffect(() => {
    if (!audioKey) return
    setGrooves(groovesFor(audioKey))
    return onGrooves((key) => { if (key === audioKey) setGrooves(groovesFor(key)) })
  }, [audioKey])
  const [grooveCanvas, setGrooveCanvas] = useState<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!grooveCanvas || !grooves) return
    drawFace(grooveCanvas, face, grooves, turn)
    let width = grooveCanvas.clientWidth
    let timer: ReturnType<typeof setTimeout>
    const observer = new ResizeObserver(() => {
      if (grooveCanvas.clientWidth === width) return
      width = grooveCanvas.clientWidth
      clearTimeout(timer)
      timer = setTimeout(() => drawFace(grooveCanvas, face, grooves, turn), 120)
    })
    observer.observe(grooveCanvas)
    return () => { observer.disconnect(); clearTimeout(timer) }
  }, [grooveCanvas, grooves, face, turn])

  // The pitch fader and 33/45 turn the platter faster or slower: retime the
  // CSS spin in place (updatePlaybackRate keeps its angle, so no jump).
  const [discEl, setDiscEl] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    discEl?.getAnimations().forEach((a) => a.updatePlaybackRate(playbackRate))
  }, [discEl, playbackRate])

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const vinylRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const [scratching, setScratching] = useState(false)

  // The score turns in time with the music, so its spokes reach the needle on
  // the beat. Checked on every tick of the clock: after a seek, a scratch or a
  // new track the disc eases round to where it should be.
  useEffect(() => {
    const spin = discEl?.getAnimations()[0]
    const audio = audioRef.current
    if (face !== "score" || scratching || !spin || !audio || !vinylRef.current) return
    const off = (Number(spin.currentTime ?? 0) / 1000 - audio.currentTime) / turn
    const turns = off - Math.round(off)
    if (Math.abs(turns) < 0.008) return
    spin.currentTime = audio.currentTime * 1000
    easeHome(vinylRef.current, turns)
  }, [currentTime, isPlaying, scratching, face, turn, discEl, audioRef])

  const { popOut, pipWindow, isPopped, pipSupported } = usePopoutPlayer()
  const desktopCard = !isPhone && !isPopped && !standalone
  const docked = desktopCard && place === "dock"
  const floating = desktopCard && place === "float"

  // Tell the store when the player is popped out, so changing dock tabs
  // doesn't close it; when it pops back in on desktop, it returns to the dock.
  useEffect(() => {
    if (standalone) return
    const st = useStore.getState()
    st.setIsMusicPopped(isPopped)
    if (!isPopped && !isPhone && st.music === "player" && st.musicPlace === "dock" && st.dock !== "music") st.openDock("music")
  }, [isPopped, isPhone, standalone])

  // The dock's pane, once it exists (the dock mounts lazily).
  const [host, setHost] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!docked) return
    let raf = 0
    const find = () => {
      const el = document.getElementById("dock-music")
      if (el) setHost(el)
      else raf = requestAnimationFrame(find)
    }
    find()
    return () => cancelAnimationFrame(raf)
  }, [docked, dock])

  const flipped = !!currentTrack && flippedSlug === currentTrack.slug
  const setFlipped = (on: boolean) => setFlippedSlug(on && currentTrack ? currentTrack.slug : null)

  // Radial visualiser drawn BEHIND the record. Bars bloom outward from behind
  // the disc edge while playing. Two scale choices that make it musical without
  // costing anything per frame:
  //   • Frequency axis is LOG-spaced. getByteFrequencyData bins are linear in Hz,
  //     but pitch is logarithmic — a linear sweep clumps everything in the bass
  //     and leaves a dead high-end tail. We precompute, once, the [lo,hi) bin band
  //     each bar averages, so each bar spans ~equal musical interval (octave-even).
  //   • Amplitude is already ~log: the analyser returns dB mapped to 0–255, so we
  //     use it linearly. We add cheap peak-decay smoothing so bars fall gracefully
  //     instead of strobing. One Float32Array, no allocation in the loop.
  // Bars are mirrored left/right so the bloom reads symmetric (bass at the top).
  useEffect(() => {
    if (!analyser || !canvasRef.current || !isExpanded) return

    const canvas = canvasRef.current
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    // When popped out, the canvas lives in the PiP document — drive its rAF from
    // that window so the PiP page actually composites each frame, and read the
    // accent from whichever document the canvas is in.
    const win = (canvas.ownerDocument?.defaultView ?? window) as Window
    const rootEl = canvas.ownerDocument?.documentElement ?? document.documentElement
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    const bufferLength = analyser.frequencyBinCount
    const dataArray = new Uint8Array(bufferLength)

    const BANDS = 40                 // logical frequency bands (mirrored → 80 bars)
    const minBin = 1                 // skip DC
    const maxBin = Math.floor(bufferLength * 0.85)
    // Precompute log-spaced band edges once (no per-frame Math.log / pow).
    const edges = new Int32Array(BANDS + 1)
    const logMin = Math.log(minBin), logMax = Math.log(maxBin)
    for (let i = 0; i <= BANDS; i++) {
      const b = Math.round(Math.exp(logMin + (logMax - logMin) * (i / BANDS)))
      edges[i] = Math.max(i === 0 ? minBin : edges[i - 1] + 1, b)
    }
    const peaks = new Float32Array(BANDS)   // smoothed per-band amplitude

    let animationId = 0
    const TWO_PI = Math.PI * 2
    // 30 fps is plenty for a ring of bars; the accent is re-read every second
    // (getComputedStyle per frame forced a style recalc). While paused the
    // bars decay to rest and then the loop stops until playback resumes.
    const FRAME_MS = 1000 / 30
    let lastFrame = 0
    let frames = 0
    let accent = "#b4424c"

    const draw = (t = 0) => {
      animationId = win.requestAnimationFrame(draw)
      if (t - lastFrame < FRAME_MS) return
      lastFrame = t
      analyser.getByteFrequencyData(dataArray)

      const W = canvas.width, H = canvas.height
      const cx = W / 2, cy = H / 2
      ctx.clearRect(0, 0, W, H)

      if (frames++ % 30 === 0) {
        accent = (win.getComputedStyle(rootEl).getPropertyValue("--color-accent-base") || "#b4424c").trim()
      }
      const inner = Math.min(W, H) * 0.30   // start just outside the disc edge
      const maxLen = Math.min(W, H) * 0.205

      ctx.strokeStyle = accent
      ctx.lineCap = "round"
      const TOTAL = BANDS * 2
      ctx.lineWidth = Math.max(1.5, (TWO_PI * inner) / TOTAL * 0.55)

      for (let i = 0; i < BANDS; i++) {
        // average the bins in this log band
        let sum = 0, n = 0
        for (let b = edges[i]; b < edges[i + 1]; b++) { sum += dataArray[b]; n++ }
        const v = (n ? sum / n : 0) / 255
        // peak-decay: rise instantly, fall slowly → graceful, non-strobing
        peaks[i] = reduce ? 0.15 : v > peaks[i] ? v : peaks[i] * 0.86 + v * 0.14
        const p = peaks[i]
        const len = p * maxLen + 1
        ctx.globalAlpha = 0.16 + p * 0.55

        // mirror band i to both sides: bass at top (−90°), treble toward bottom
        for (const sign of [-1, 1]) {
          const ang = -Math.PI / 2 + sign * (i / TOTAL) * TWO_PI
          const c = Math.cos(ang), s = Math.sin(ang)
          ctx.beginPath()
          ctx.moveTo(cx + c * inner, cy + s * inner)
          ctx.lineTo(cx + c * (inner + len), cy + s * (inner + len))
          ctx.stroke()
        }
      }
      ctx.globalAlpha = 1

      if (!isPlaying) {
        let energy = 0
        for (let i = 0; i < BANDS; i++) energy += peaks[i]
        if (reduce || energy < 0.02 * BANDS) win.cancelAnimationFrame(animationId)
      }
    }

    draw()
    return () => win.cancelAnimationFrame(animationId)
    // re-bind when popping in/out so the rAF targets the right window/canvas
  }, [analyser, isExpanded, pipWindow, isPlaying, host, flipped])

  // Pre-decode the current track for scratching so the first scratch is instant
  // (no ~5MB fetch+decode mid-gesture). Fires as soon as the player is open and
  // the analyser exists (the analyser appears after the first user interaction,
  // so this re-runs once audio is unlocked) and whenever the track changes. The
  // decode runs off-thread; a small delay avoids competing with first paint.
  useEffect(() => {
    if (!isExpanded || !effectsInput || !currentTrack?.audio) return
    const url = currentTrack.audio
    const t = setTimeout(() => { void prewarmScratch(effectsInput, url) }, 150)
    return () => clearTimeout(t)
  }, [isExpanded, effectsInput, currentTrack?.audio])

  // --- Hands on the record. A press waits to see what it is:
  //  • drag → scratch. <audio> can't play backwards, so the platter (an
  //    AudioWorklet reading the decoded track at a signed, hand-driven
  //    velocity: src/lib/scratchEngine.ts) takes the sound, and on release
  //    hands it back at the same point. The hand's speed is sampled once a
  //    frame over the last ~40 ms of movement, so holding still holds the
  //    record still. Falls back to silent scrubbing if the engine can't start.
  //  • tap on the grooves → needle drop: the arm swings there and plays from
  //    that point (outer rim = start of the side, label edge = the end).
  //  • tap on the label → play / pause.
  const onRecordDown = useCallback((e: React.PointerEvent) => {
    const vinyl = vinylRef.current
    const audio = audioRef.current
    if (!vinyl || !audio || e.button > 0) return
    e.preventDefault()
    const rect = vinyl.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const angleOf = (px: number, py: number) => Math.atan2(py - cy, px - cx)
    const TWO_PI = Math.PI * 2
    // A 33⅓ record turns 0.555 rev/s: that hand speed is normal playback.
    const VEL_PER_REV_S = 1.8
    const WINDOW_MS = 40
    const startX = e.clientX, startY = e.clientY
    try { vinyl.setPointerCapture(e.pointerId) } catch { /* not capturable */ }

    let scratching = false
    let lastAngle = angleOf(e.clientX, e.clientY)
    let rotation = 0
    const samples: Array<{ t: number; r: number }> = []
    let wasPlaying = false
    let platter: Platter | null = null
    let ended = false
    let raf = 0
    let lastScrubRot = 0

    const begin = (t: number) => {
      scratching = true
      vinyl.getAnimations().forEach((a) => a.cancel())
      samples.push({ t, r: 0 })
      wasPlaying = playingRef.current
      const trackUrl = audio.currentSrc || audio.src
      audio.pause()                       // the platter takes the sound
      setScratching(true)
      if (effectsInput && trackUrl) {
        engage(effectsInput, trackUrl, audio.currentTime, 1).then((p) => {
          if (!p) return
          if (ended) { void p.release(audio, wasPlaying); return }   // let go before it loaded
          platter = p
        })
      }
      raf = requestAnimationFrame(tick)
    }

    const tick = () => {
      raf = requestAnimationFrame(tick)
      const now = performance.now()
      while (samples.length > 2 && samples[1].t < now - WINDOW_MS) samples.shift()
      const base = samples[0]
      const span = Math.max(now - base.t, 8)
      const revPerSec = ((rotation - base.r) / TWO_PI) / (span / 1000)
      const vel = Math.max(-4, Math.min(4, revPerSec * VEL_PER_REV_S))
      if (platter) {
        platter.setVelocity(vel)
      } else if (rotation !== lastScrubRot) {
        const d = ((rotation - lastScrubRot) / TWO_PI) * VEL_PER_REV_S
        lastScrubRot = rotation
        audio.currentTime = Math.max(0, Math.min(audio.duration || Infinity, audio.currentTime + d))
      }
    }

    const onMove = (ev: PointerEvent) => {
      if (!scratching) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 4) return
        begin(ev.timeStamp)
      }
      const a = angleOf(ev.clientX, ev.clientY)
      let d = a - lastAngle
      if (d > Math.PI) d -= TWO_PI
      else if (d < -Math.PI) d += TWO_PI
      lastAngle = a
      rotation += d
      samples.push({ t: ev.timeStamp, r: rotation })
      vinyl.style.transform = `rotate(${rotation}rad)`
    }

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      try { vinyl.releasePointerCapture(ev.pointerId) } catch { /* already released */ }
      ended = true

      if (!scratching) {
        if (ev.type === "pointercancel") return
        const radius = Math.hypot(ev.clientX - cx, ev.clientY - cy) / (rect.width / 2)
        const face = useStore.getState().recordFace
        if (radius < FACES[face].label) return togglePlay()
        const progress = progressAt(radius, face)
        if (progress === null || !audio.duration) return
        if (effectsInput) playNeedleDrop(effectsInput)
        seek(progress * audio.duration)
        if (!playingRef.current) togglePlay()
        return
      }

      cancelAnimationFrame(raf)
      setScratching(false)
      easeHome(vinyl, 0)
      if (platter) void platter.release(audio, wasPlaying)
      else if (wasPlaying) audio.play().catch(() => { /* autoplay guard */ })
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    // Touch: a gesture the browser takes over (or a lost capture) must end the
    // scratch too, or the deck stayed silent until the next click.
    window.addEventListener("pointercancel", onUp)
  }, [audioRef, effectsInput, seek, togglePlay])

  // --- Drag the card. Docked, pulling the header out of the dock floats it
  // under the hand; floating, the header moves it, and letting go at the right
  // edge docks it again. Position is written straight to the element while
  // dragging and stored once on release.
  const onHeaderDown = useCallback((e: React.PointerEvent) => {
    if (isPhone || isPopped || standalone || e.button > 0) return
    if ((e.target as HTMLElement).closest("button, a, input")) return
    const panel = panelRef.current
    if (!panel) return
    e.preventDefault()
    const r = panel.getBoundingClientRect()
    let dx = Math.min(e.clientX - r.left, FLOAT_W - 24)
    const dy = e.clientY - r.top
    const startX = e.clientX, startY = e.clientY
    let moved = false
    let last: { x: number; y: number } | null = null

    const onMove = (ev: PointerEvent) => {
      const st = useStore.getState()
      const threshold = st.musicPlace === "dock" ? 24 : 4
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) < threshold) return
      moved = true
      const pos = clampFloat(ev.clientX - dx, ev.clientY - dy)
      last = pos
      if (st.musicPlace === "dock") {
        dx = Math.min(dx, FLOAT_W / 2)
        st.setMusicFloatPos(clampFloat(ev.clientX - dx, ev.clientY - dy))
        st.setMusicPlace("float")
        return
      }
      const el = panelRef.current
      if (el) { el.style.left = `${pos.x}px`; el.style.top = `${pos.y}px` }
    }
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", onUp)
      window.removeEventListener("pointercancel", onUp)
      if (!moved) return
      const st = useStore.getState()
      if (ev.clientX > window.innerWidth - 32) st.setMusicPlace("dock")
      else if (last) st.setMusicFloatPos(last)
    }
    window.addEventListener("pointermove", onMove)
    window.addEventListener("pointerup", onUp)
    window.addEventListener("pointercancel", onUp)
  }, [isPhone, isPopped, standalone])

  // The turntable in a window of its own (the music room): it outlives this
  // tab, which a Picture-in-Picture window can't. This tab stops playing so the
  // two don't overlap.
  const openOwnWindow = () => {
    const url = new URL(roomUrl("music"))
    if (currentTrack) url.searchParams.set("track", currentTrack.slug)
    url.searchParams.set("t", String(Math.floor(audioRef.current?.currentTime ?? 0)))
    if (isPlaying) url.searchParams.set("play", "1")
    url.searchParams.set("face", face)
    const win = window.open(url.href, "subsurfaces-turntable", "popup,width=360,height=640")
    if (!win) return
    if (isPlaying) togglePlay()
    useStore.getState().setMusic("bar")
  }

  if (!isExpanded) return null

  const at = floatPos ?? { x: window.innerWidth - FLOAT_W - 16, y: 50 }
  const clamped = clampFloat(at.x, at.y)
  const floatStyle = { left: clamped.x, top: clamped.y } as React.CSSProperties

  // The tone arm: on the record while it plays (or under a hand), tracking
  // inward through the side; lifted back to its rest when paused.
  const onRecord = isPlaying || scratching
  const armDeg = onRecord && duration ? armAngle(grooveRadius(currentTime / duration, face)) : ARM.rest

  const formatTime = (time: number) => {
    const mins = Math.floor(time / 60)
    const secs = Math.floor(time % 60)
    return `${mins}:${secs.toString().padStart(2, "0")}`
  }

  const panel = (
    <div
      ref={panelRef}
      className={[
        styles.musicPanel,
        isPopped && styles.popped,
        docked && styles.docked,
        floating && styles.floating,
        standalone && styles.standalone,
      ].filter(Boolean).join(" ")}
      style={floating ? floatStyle : undefined}
      data-testid="music-player"
    >
      <div
        className={styles.header}
        onPointerDown={desktopCard ? onHeaderDown : undefined}
        data-draggable={desktopCard || undefined}
        title={docked ? "Drag out of the dock to float it" : floating ? "Drag to move; drop at the right edge to dock it" : undefined}
      >
        <div className={styles.trackMeta}>
          {currentTrack?.scUrl ? (
            <a
              className={styles.title}
              href={currentTrack.scUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open “${currentTrack.title}” on SoundCloud`}
            >
              {currentTrack.title}
            </a>
          ) : (
            <div className={styles.title}>{currentTrack?.title}</div>
          )}
          <div className={styles.artist}>{currentTrack?.artist}</div>
        </div>
        <div className={styles.headerActions}>
          {currentTrack && (
            <button
              className={`${styles.iconAction} ${flipped ? styles.active : ""}`}
              onClick={() => setFlipped(!flipped)}
              title={flipped ? "Turn the record back over" : "Turn it over: the sleeve"}
              aria-label={flipped ? "Show the record" : "Show the sleeve: liner notes"}
              aria-pressed={flipped}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="4" y="4" width="16" height="16" rx="1" />
                <path d="M8 9h8M8 13h8M8 17h5" />
              </svg>
            </button>
          )}
          {desktopCard && (
            <button
              className={styles.iconAction}
              onClick={() => useStore.getState().setMusicPlace(floating ? "dock" : "float")}
              title={floating ? "Back into the dock" : "Float it over the page"}
              aria-label={floating ? "Dock the player" : "Float the player"}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                {floating
                  ? <><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M15 4v16" /></>
                  : <><rect x="3" y="9" width="12" height="11" rx="1" /><path d="M9 5h11a1 1 0 0 1 1 1v9" /></>}
              </svg>
            </button>
          )}
          {!standalone && (
            <button
              className={styles.iconAction}
              onClick={openOwnWindow}
              title="Its own window: keeps playing after this tab closes"
              aria-label="Open the turntable in its own window"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
              </svg>
            </button>
          )}
          {pipSupported && !standalone && (
            <button
              className={`${styles.iconAction} ${isPopped ? styles.active : ""}`}
              onClick={popOut}
              title="Pop out player"
              aria-label="Pop out player into a floating window"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M4 8V5a1 1 0 0 1 1-1h3M20 8V5a1 1 0 0 0-1-1h-3M4 16v3a1 1 0 0 0 1 1h3M20 16v3a1 1 0 0 1-1 1h-3" />
                <rect x="8" y="9" width="8" height="6" rx="1" />
              </svg>
            </button>
          )}
          <button
            className={`${styles.iconAction} ${isPlaylistOpen ? styles.active : ""}`}
            onClick={() => setIsPlaylistOpen(!isPlaylistOpen)}
            title="Toggle Playlist"
            aria-label="Toggle playlist"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
            </svg>
          </button>
          {!standalone && (
            <button
              className={styles.closeBtn}
              onClick={() => useStore.getState().setMusic("bar")}
              title="Close Player"
              aria-label="Close player"
            >
              &times;
            </button>
          )}
        </div>
      </div>

      <div className={styles.mainContent}>
        {currentTrack && (
          <div className={styles.coverWrap} data-flipped={flipped || undefined}>
            <div className={styles.face} data-face={face}>
            <canvas ref={canvasRef} width="320" height="320" className={styles.viz} />
            <div
              ref={vinylRef}
              className={`${styles.vinyl} ${isPlaying ? styles.spinning : ""} ${scratching ? styles.scratching : ""}`}
              onPointerDown={onRecordDown}
              title={`Drag to scratch · tap the grooves to drop the ${face === "disc" ? "laser" : "needle"} · tap the ${face === "disc" ? "middle" : "label"} to play or pause`}
            >
              <div ref={setDiscEl} className={styles.disc} style={{ animationDuration: `${turn}s` }}>
                {face === "disc" ? (
                  <>
                    <img src={markRing} alt="" className={styles.print} draggable={false} />
                    <span className={styles.hub} />
                  </>
                ) : (
                  <>
                    {grooves && <canvas key={face} ref={setGrooveCanvas} className={styles.grooves} aria-hidden="true" />}
                    <span className={styles.label} style={{ width: `${FACES[face].label * 100}%` }}>
                      <img src={markBare} alt="" draggable={false} />
                    </span>
                    <span className={styles.spindle} />
                  </>
                )}
              </div>
            </div>
            <div className={styles.light} aria-hidden="true" />
            {face === "disc"
              ? <span className={styles.laser} data-on={onRecord || undefined} style={{ top: `${50 - 41 * grooveRadius(duration ? currentTime / duration : 0, face)}%` }} />
              : <ToneArm deg={armDeg} />}
            </div>
            <div className={`${styles.face} ${styles.back}`} aria-hidden={!flipped}>
              {flipped && <Sleeve track={currentTrack} index={currentTrackIndex} count={tracks.length} />}
            </div>
          </div>
        )}

        <div className={styles.progressArea}>
          <input
            type="range"
            min="0"
            max={duration || 0}
            value={currentTime}
            onChange={(e) => seek(parseFloat(e.target.value))}
            className={styles.progressBar}
            aria-label="Seek"
            aria-valuetext={`${formatTime(currentTime)} of ${formatTime(duration)}`}
            style={{ "--pct": `${duration ? (currentTime / duration) * 100 : 0}%` } as React.CSSProperties}
          />
          <div className={styles.timeInfo}>
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        <div className={styles.controls}>
          <button className={styles.controlBtn} onClick={prevTrack} aria-label="Previous track">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 20L9 12L19 4V20ZM5 19V5H7V19H5Z" />
            </svg>
          </button>
          <button className={styles.playBtn} onClick={togglePlay} aria-label="Play or pause">
            {isPlaying ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M6 19H10V5H6V19ZM14 5V19H18V5H14Z" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5V19L19 12L8 5Z" />
              </svg>
            )}
          </button>
          <button className={styles.controlBtn} onClick={nextTrack} aria-label="Next track">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M5 4L15 12L5 20V4ZM19 5V19H17V5H19Z" />
            </svg>
          </button>
        </div>

        <div className={styles.volumeArea}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ opacity: 0.4 }}>
            <path d="M11 5L6 9H2V15H6L11 19V5Z" />
          </svg>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={(e) => setVolume(parseFloat(e.target.value))}
            className={styles.volumeSlider}
            aria-label="Volume"
            aria-valuetext={`${Math.round(volume * 100)}%`}
          />
        </div>

        <DeckStrip />
      </div>

      {isPlaylistOpen && (
        <div className={styles.playlist}>
          {tracks.map((track, i) => (
            <button
              key={track.slug}
              type="button"
              className={`${styles.trackItem} ${i === currentTrackIndex ? styles.active : ""}`}
              aria-current={i === currentTrackIndex || undefined}
              onClick={() => playTrack(i)}
            >
              <span className={styles.idx}>{(i + 1).toString().padStart(2, '0')}</span>
              <span className={styles.tTitle}>{track.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )

  // When popped out, portal the panel into the PiP window. createPortal keeps
  // the React tree intact (context, state, handlers all work) even though the
  // DOM lands in another document — unlike physically moving the node.
  if (pipWindow) return createPortal(panel, pipWindow.document.body)
  // Desktop: into the dock's turntable tab
  if (docked) return host ? createPortal(panel, host) : null
  return panel
}

/**
 * Ease the disc back to rest from wherever a hand left it, plus `turns` more (how
 * far the spin underneath has just been moved the other way), by the short way round.
 */
function easeHome(vinyl: HTMLElement, turns: number): void {
  const now = new DOMMatrixReadOnly(getComputedStyle(vinyl).transform)
  const from = turns + Math.atan2(now.b, now.a) / (Math.PI * 2)
  vinyl.getAnimations().forEach((a) => a.cancel())
  vinyl.style.transform = ""
  vinyl.animate(
    [{ transform: `rotate(${from - Math.round(from)}turn)` }, { transform: "rotate(0turn)" }],
    { duration: 350, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  )
}

/**
 * The tone arm, drawn in the face's 0..100 box (see record.ts ARM): a base,
 * a counterweight, the tube and a headshell whose stylus lands at the angle
 * `armAngle` worked out. Decorative; the record itself takes the clicks.
 */
function ToneArm({ deg }: { deg: number }) {
  const { px, py, length } = ARM
  return (
    <svg className={styles.arm} viewBox="0 0 100 100" aria-hidden="true">
      <circle cx={px} cy={py} r={5.4} className={styles.armPlinth} />
      <g className={styles.armBody} style={{ transform: `rotate(${deg}deg)` }}>
        <rect x={px - 10} y={py - 2} width={5.5} height={4} rx={0.8} className={styles.armWeight} />
        <line x1={px - 4.5} y1={py} x2={px + length - 7} y2={py} className={styles.armTube} />
        <rect x={px + length - 8} y={py - 1.6} width={8.6} height={3.2} rx={0.7} className={styles.armHead} />
        <circle cx={px + length} cy={py + 0.4} r={0.55} className={styles.armStylus} />
      </g>
      <circle cx={px} cy={py} r={2.1} className={styles.armPivot} />
    </svg>
  )
}
