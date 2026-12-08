import { useEffect, useState } from "react"
import { onBeat, samplePulse } from "@/lib/musicSignal"
import { GLORP_GREEN, MOODS, type Mood } from "./glorp"

/**
 * Just glorp's face, cycling through a mood's frames. The homepage avatar,
 * the OS pet and GlorpPeek all draw this. Pauses while the tab is hidden.
 *
 * With `beat`, the frames step with the music instead of the clock: one move
 * per kick (src/lib/musicSignal.ts), falling back to the interval when the
 * music goes quiet, so glorp dances in time and never freezes.
 */
export function GlorpFace({ mood, interval = 900, beat = false, className, style }: {
  mood: Mood
  interval?: number
  beat?: boolean
  className?: string
  style?: React.CSSProperties
}) {
  const frames = MOODS[mood]
  const [frame, setFrame] = useState(0)

  useEffect(() => {
    let lastStep = performance.now()
    const step = () => {
      lastStep = performance.now()
      if (document.visibilityState === "visible") setFrame((f) => f + 1)
    }
    const id = window.setInterval(() => {
      if (!beat || performance.now() - lastStep > interval * 1.6) step()
    }, interval)
    if (!beat) return () => window.clearInterval(id)
    // Something has to sample the beat each frame; samplePulse is shared and
    // cached per frame, so this costs nothing extra beside the background.
    let raf = 0
    const tick = (t: number) => { raf = requestAnimationFrame(tick); samplePulse(t) }
    raf = requestAnimationFrame(tick)
    const off = onBeat(() => { if (performance.now() - lastStep > 220) step() })
    return () => { window.clearInterval(id); cancelAnimationFrame(raf); off() }
  }, [interval, beat])

  const [antennae, face, body] = frames[frame % frames.length]
  return (
    <pre
      className={className}
      aria-hidden="true"
      style={{ margin: 0, fontFamily: "var(--font-code)", lineHeight: 1.15, color: GLORP_GREEN, background: "none", ...style }}
    >
      {antennae}
      {"\n"}
      {face}
      {"\n"}
      {body}
    </pre>
  )
}
