/**
 * What a track looks like pressed into a record, read from its decoded audio:
 * three bands (kick, body, hats) in slices of a few milliseconds, and the
 * overall loudness in 240 coarse ones. Pure, so the browser (scratchEngine),
 * the sync script and the tests share it.
 */

export interface Grooves {
  /** 0..255 per slice: below 140 Hz, the middle, above 2.5 kHz. */
  low: Uint8Array
  mid: Uint8Array
  high: Uint8Array
  /** Seconds per slice. */
  step: number
  /** Loudness of the whole track in LOUD_BINS slices, 0..1. */
  loud: Float32Array
}

export const LOUD_BINS = 240
const SLICE = 0.0116

const pause = () => new Promise<void>((r) => setTimeout(r, 0))

/** RMS per slice of each band (two one-pole splits). Yields between chunks: this runs on the main thread. */
export async function readBands(x: Float32Array, rate: number): Promise<{ bands: [Float32Array, Float32Array, Float32Array]; step: number }> {
  const hop = Math.max(1, Math.round(rate * SLICE))
  const n = Math.floor(x.length / hop)
  const bands: [Float32Array, Float32Array, Float32Array] = [new Float32Array(n), new Float32Array(n), new Float32Array(n)]
  const kLow = 1 - Math.exp((-2 * Math.PI * 140) / rate)
  const kHigh = 1 - Math.exp((-2 * Math.PI * 2500) / rate)
  let l = 0, h = 0
  for (let i = 0; i < n; i++) {
    let a = 0, b = 0, c = 0
    for (let j = i * hop, end = j + hop; j < end; j++) {
      const v = x[j]
      l += kLow * (v - l)
      h += kHigh * (v - h)
      a += l * l
      b += (h - l) * (h - l)
      c += (v - h) * (v - h)
    }
    bands[0][i] = Math.sqrt(a / hop)
    bands[1][i] = Math.sqrt(b / hop)
    bands[2][i] = Math.sqrt(c / hop)
    if ((i & 1023) === 1023) await pause()
  }
  return { bands, step: hop / rate }
}

/** Stretch a band over 0..255, ignoring its quietest 5% and loudest 1.5%. */
function level(band: Float32Array): Uint8Array {
  const sorted = Float32Array.from(band).sort()
  const lo = sorted[Math.floor(band.length * 0.05)] ?? 0
  const hi = sorted[Math.floor(band.length * 0.985)] ?? 0
  const out = new Uint8Array(band.length)
  if (hi - lo < 1e-6) return out
  for (let i = 0; i < band.length; i++) out[i] = Math.max(0, Math.min(1, (band[i] - lo) / (hi - lo))) * 255
  return out
}

export async function readGrooves(x: Float32Array, rate: number): Promise<Grooves> {
  const { bands, step } = await readBands(x, rate)
  const [low, mid, high] = bands
  const n = low.length
  const loud = new Float32Array(LOUD_BINS)
  let peak = 1e-6
  for (let b = 0; b < LOUD_BINS; b++) {
    const from = Math.floor((b * n) / LOUD_BINS)
    const to = Math.max(from + 1, Math.floor(((b + 1) * n) / LOUD_BINS))
    let sum = 0
    for (let i = from; i < to && i < n; i++) sum += low[i] ** 2 + mid[i] ** 2 + high[i] ** 2
    loud[b] = Math.sqrt(sum / (to - from))
    if (loud[b] > peak) peak = loud[b]
  }
  for (let b = 0; b < LOUD_BINS; b++) loud[b] /= peak
  return { low: level(low), mid: level(mid), high: level(high), step, loud }
}

/**
 * The track's tempo in BPM, always given between 90 and 180 (80 and 160 look
 * the same from here), or null if it hasn't a steady one.
 *
 * Correlates the drum onsets with themselves a whole number of beats later:
 * short gaps to find likely neighbourhoods, then gaps of up to 64 beats, which
 * only agree when the figure is right to a few hundredths.
 */
export async function readTempo(x: Float32Array, rate: number): Promise<{ bpm: number | null; strength: number }> {
  const { bands, step } = await readBands(x, rate)
  const n = bands[0].length
  const onset = new Float32Array(n)
  for (let i = 1; i < n; i++) {
    for (const b of [bands[0], bands[2]]) onset[i] += Math.max(0, Math.log1p(200 * b[i]) - Math.log1p(200 * b[i - 1]))
  }
  let mean = 0
  for (const v of onset) mean += v / n
  let power = 0
  for (let i = 0; i < n; i++) { onset[i] -= mean; power += (onset[i] * onset[i]) / n }
  const against = (bpm: number, beats: number[]) => {
    const beat = 60 / bpm / step
    let total = 0, used = 0
    for (const m of beats) {
      const lag = beat * m, whole = Math.floor(lag), part = lag - whole
      if (whole + 1 >= n * 0.8) continue
      let sum = 0
      const end = n - whole - 1
      for (let i = 0; i < end; i++) sum += onset[i] * (onset[i + whole] * (1 - part) + onset[i + whole + 1] * part)
      total += sum / end / power
      used++
    }
    return used ? total / used : 0
  }
  const search = (from: number, to: number, by: number, beats: number[]) => {
    const found: { bpm: number; r: number }[] = []
    for (let bpm = from; bpm <= to; bpm += by) found.push({ bpm, r: against(bpm, beats) })
    return found.sort((a, b) => b.r - a.r)
  }
  // Long gaps alone also fit relatives of the tempo (two thirds of it, four
  // fifths), short ones alone can miss it, so a candidate needs both. Set in a
  // DAW, it is almost always a whole number: anything else has to earn it.
  const rough: { bpm: number; r: number }[] = []
  for (const c of search(90.5, 180.4, 0.1, [1, 2, 4, 8])) {
    if (rough.every((o) => Math.abs(o.bpm - c.bpm) > 1.5)) rough.push(c)
    if (rough.length === 7) break
  }
  let bpm = 0, strength = -1, best = -1
  for (const c of rough) {
    await pause()
    const near = search(c.bpm - 0.8, c.bpm + 0.8, 0.02, [4, 8, 16])[0]
    const fine = search(near.bpm - 0.1, near.bpm + 0.1, 0.01, [16, 32, 64])[0]
    const whole = Math.round(fine.bpm)
    const isWhole = Math.abs(fine.bpm - whole) < 0.1
    const score = (c.r + fine.r) * (isWhole ? 1 : 0.75)
    if (score > best) [best, strength, bpm] = [score, fine.r, isWhole ? whole : Math.round(fine.bpm * 100) / 100]
  }
  return { bpm: strength >= 0.12 ? bpm : null, strength }
}
