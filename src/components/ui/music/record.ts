import type { Grooves } from "@/lib/grooves"
import type { RecordFace } from "@/store"

/**
 * The record as an object: its three faces, where the music runs on each, where
 * the tone arm sits, what colour the label is.
 *
 *  - score: the song wound so one turn is four bars. Drums line up as spokes,
 *    and since the disc turns in time, each spoke meets the needle on its beat.
 *  - pressing: black vinyl under a light that stays still.
 *  - disc: a CD, which plays from the middle outwards under a small laser.
 *
 * Geometry is in units of the record's radius (1 = the rim).
 */

export const FACES: Record<RecordFace, { label: number; start: number; end: number }> = {
  score: { label: 0.36, start: 0.95, end: 0.4 },
  pressing: { label: 0.39, start: 0.95, end: 0.44 },
  disc: { label: 0.22, start: 0.26, end: 0.95 },
}

/** Progress through the side (0..1) → radius on the record. */
export function grooveRadius(progress: number, face: RecordFace): number {
  const { start, end } = FACES[face]
  return start + Math.min(1, Math.max(0, progress)) * (end - start)
}

/** Radius where the hand touched → progress through the side, or null off the grooves. */
export function progressAt(radius: number, face: RecordFace): number | null {
  const { label, start, end } = FACES[face]
  if (radius < label || radius > 1) return null
  return Math.min(1, Math.max(0, (radius - start) / (end - start)))
}

const BARS_PER_TURN = 4

/** Seconds the disc takes to go round: four bars on the score, 33⅓ rpm-ish otherwise. */
export function turnSeconds(face: RecordFace, bpm?: number | null): number {
  if (face !== "score") return 4
  return bpm ? (BARS_PER_TURN * 4 * 60) / bpm : 6
}

// --- The tone arm, in the face's 0..100 viewBox (the record is centred at 50,50
// with radius 41: `.vinyl` is 82% of the face). The pivot sits off the top right
// corner of the record; the arm rotates about it.
export const ARM = { px: 91, py: 11, length: 52, cx: 50, cy: 50, disc: 41, rest: 84 } as const

/** Degrees to rotate the arm (0 = pointing right) so the stylus sits at `radius` (0..1). */
export function armAngle(radius: number): number {
  const { px, py, length, cx, cy, disc } = ARM
  const r = radius * disc
  const dx = cx - px, dy = cy - py
  const d = Math.hypot(dx, dy)
  const cos = (length * length + d * d - r * r) / (2 * length * d)
  const phi = Math.acos(Math.min(1, Math.max(-1, cos)))
  return ((Math.atan2(dy, dx) - phi) * 180) / Math.PI
}

/** Where the stylus sits, as an angle round the disc (0 = three o'clock, clockwise). */
function stylusAngle(radius: number): number {
  const { px, py, length, cx, cy } = ARM
  const a = (armAngle(radius) * Math.PI) / 180
  return Math.atan2(py + length * Math.sin(a) - cy, px + length * Math.cos(a) - cx)
}

/** Draw a face for this track. Once per track and size: the disc turns as a whole layer. */
export function drawFace(canvas: HTMLCanvasElement, face: RecordFace, grooves: Grooves, turn: number): void {
  const size = canvas.clientWidth
  if (!size) return
  const dpr = Math.min(2, (canvas.ownerDocument.defaultView ?? window).devicePixelRatio || 1)
  canvas.width = canvas.height = Math.round(size * dpr)
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const R = canvas.width / 2
  ctx.translate(R, R)
  if (face === "score") drawScore(ctx, R, grooves, turn)
  else if (face === "pressing") drawPressing(ctx, R, grooves)
}

const STEPS = 256 // per turn: sixteen to the beat

function drawScore(ctx: CanvasRenderingContext2D, R: number, g: Grooves, turn: number): void {
  const { start, end } = FACES.score
  const seconds = g.low.length * g.step
  const steps = Math.floor((seconds / turn) * STEPS)
  if (steps < 1) return
  const span = turn / STEPS
  const arc = ((Math.PI * 2) / STEPS) * 1.04
  ctx.strokeStyle = "#e9e6df"
  ctx.lineWidth = Math.max(0.6, (((start - end) * R) / (steps / STEPS)) * 0.82)
  for (let i = 0; i < steps; i++) {
    const from = Math.floor((i * span) / g.step)
    const to = Math.max(from + 1, Math.floor(((i + 1) * span) / g.step))
    let low = 0, mid = 0, high = 0
    for (let k = from; k < to; k++) { low += g.low[k]; mid += g.mid[k]; high += g.high[k] }
    const n = (to - from) * 255
    const ink = Math.min(1, (low / n) ** 1.6 * 0.95 + (high / n) ** 1.3 * 0.8 + (mid / n) * 0.12)
    if (ink < 0.04) continue
    const radius = grooveRadius(i / steps, "score")
    // The disc turns clockwise, so later music lies anticlockwise of the needle.
    const at = stylusAngle(radius) - (i / STEPS) * Math.PI * 2
    ctx.globalAlpha = ink
    ctx.beginPath()
    ctx.arc(0, 0, radius * R, at - arc, at)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

function drawPressing(ctx: CanvasRenderingContext2D, R: number, g: Grooves): void {
  const ring = (radius: number, colour: string, width: number) => {
    ctx.strokeStyle = colour
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.arc(0, 0, radius * R, 0, Math.PI * 2)
    ctx.stroke()
  }
  const rings = Math.max(60, Math.round(R * 0.62))
  const bins = g.loud.length
  for (let i = 0; i < rings; i++) {
    const p = i / (rings - 1)
    const at = Math.min(bins - 1, Math.floor(p * bins))
    let sum = 0, n = 0
    for (let k = Math.max(0, at - 2); k <= Math.min(bins - 1, at + 2); k++) { sum += g.loud[k]; n++ }
    const grain = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1
    // A dark band where the arrangement thins out, as on a real record.
    ring(grooveRadius(p, "pressing"), `rgba(0,0,0,${0.12 + grain * 0.16 + (sum / n < 0.5 ? 0.3 : 0)})`, R * 0.0042)
  }
  for (const r of [0.972, 0.43, 0.415]) ring(r, "rgba(255,255,255,0.14)", R * 0.003)
}
