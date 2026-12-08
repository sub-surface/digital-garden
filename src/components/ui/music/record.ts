/**
 * The record as an object: where the grooves are, where the tone arm sits,
 * what the grooves look like for this track, what colour its label is.
 *
 * Geometry is in units of the record's radius (1 = the rim). The label covers
 * the middle 54% of the disc (MusicPlayer.module.scss `.label`), so music runs
 * from the lead-in near the rim to the run-out just outside the label.
 */

export const GROOVE_OUT = 0.95
export const GROOVE_IN = 0.6
export const LABEL_R = 0.54

/** Progress through the side (0..1) → radius on the record. */
export function grooveRadius(progress: number): number {
  return GROOVE_OUT - Math.min(1, Math.max(0, progress)) * (GROOVE_OUT - GROOVE_IN)
}

/** Radius where the hand touched → progress through the side, or null off the grooves. */
export function progressAt(radius: number): number | null {
  if (radius < LABEL_R || radius > 1) return null
  return Math.min(1, Math.max(0, (GROOVE_OUT - radius) / (GROOVE_OUT - GROOVE_IN)))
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

/**
 * Draw this track's grooves: one ring per slice of the song, from the lead-in
 * at the rim to the run-out by the label. Loud passages press dense, bright
 * grooves; quiet ones leave the pale bands you can see on a real record
 * between tracks. Drawn once per track (the disc spins as a whole layer).
 */
export function drawGrooves(canvas: HTMLCanvasElement, envelope: Float32Array): void {
  const size = canvas.clientWidth
  if (!size) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.width = canvas.height = Math.round(size * dpr)
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, size, size)
  const c = size / 2
  const rings = Math.max(40, Math.round(size * 0.45))
  // lead-in and run-out: a few fine, even, unmodulated grooves
  const fine = (r: number, a: number) => {
    ctx.strokeStyle = `rgba(255,255,255,${a})`
    ctx.lineWidth = 0.5
    ctx.beginPath()
    ctx.arc(c, c, r * c, 0, Math.PI * 2)
    ctx.stroke()
  }
  for (let r = 0.985; r > GROOVE_OUT; r -= 0.012) fine(r, 0.05)
  for (let r = GROOVE_IN - 0.012; r > LABEL_R + 0.02; r -= 0.02) fine(r, 0.035)
  const n = envelope.length
  for (let i = 0; i < rings; i++) {
    const p = i / (rings - 1)
    const v = envelope[Math.min(n - 1, Math.floor(p * n))]
    const r = grooveRadius(p) * c
    ctx.strokeStyle = `rgba(255,255,255,${0.012 + v * 0.085})`
    ctx.lineWidth = 0.4 + v * 0.5
    ctx.beginPath()
    ctx.arc(c, c, r, 0, Math.PI * 2)
    ctx.stroke()
  }
}

const inkCache = new Map<string, string>()

/**
 * The label's printed colour, picked from the cover: the most saturated
 * mid-tone among a 24×24 sample (dark and washed-out pixels don't count), so a
 * mostly-black cover with one red stripe gets a red label. Covers are served
 * same-origin (/api/music/covers), so the canvas isn't tainted.
 */
export function labelInk(url: string): Promise<string | null> {
  const hit = inkCache.get(url)
  if (hit) return Promise.resolve(hit)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.decoding = "async"
    img.onerror = () => resolve(null)
    img.onload = () => {
      try {
        const S = 24
        const canvas = document.createElement("canvas")
        canvas.width = canvas.height = S
        const ctx = canvas.getContext("2d", { willReadFrequently: true })
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, S, S)
        const px = ctx.getImageData(0, 0, S, S).data
        let best = -1, br = 0, bg = 0, bb = 0
        let ar = 0, ag = 0, ab = 0
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i], g = px[i + 1], b = px[i + 2]
          ar += r; ag += g; ab += b
          const max = Math.max(r, g, b), min = Math.min(r, g, b)
          const light = (max + min) / 510
          const sat = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255))
          const score = sat * (1 - Math.abs(light - 0.5) * 1.6)
          if (score > best) { best = score; br = r; bg = g; bb = b }
        }
        const count = px.length / 4
        const ink = best > 0.18
          ? `rgb(${br}, ${bg}, ${bb})`
          : `rgb(${Math.round(ar / count)}, ${Math.round(ag / count)}, ${Math.round(ab / count)})`
        inkCache.set(url, ink)
        resolve(ink)
      } catch {
        resolve(null)
      }
    }
    img.src = url
  })
}
