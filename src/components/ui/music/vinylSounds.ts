/**
 * The turntable's own sounds, synthesised once per AudioContext: a reverb
 * impulse, a loop of surface noise, and the thump of a needle landing. All
 * deterministic (seeded), all tiny next to the music itself.
 */

/** Small seeded PRNG (mulberry32), so the dust sounds the same every visit. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const cache = new WeakMap<BaseAudioContext, { impulse?: AudioBuffer; crackle?: AudioBuffer; drop?: AudioBuffer }>()
function slot(ctx: BaseAudioContext) {
  let s = cache.get(ctx)
  if (!s) cache.set(ctx, (s = {}))
  return s
}

/**
 * A plate-ish room: 2.6 s of stereo noise under an exponential decay, darkened
 * as it fades (a one-pole low-pass that closes over the tail), 12 ms predelay.
 */
export function reverbImpulse(ctx: BaseAudioContext): AudioBuffer {
  const s = slot(ctx)
  if (s.impulse) return s.impulse
  const rate = ctx.sampleRate
  const length = Math.floor(rate * 2.6)
  const pre = Math.floor(rate * 0.012)
  const buf = ctx.createBuffer(2, length, rate)
  for (let c = 0; c < 2; c++) {
    const rand = rng(17 + c)
    const data = buf.getChannelData(c)
    let lp = 0
    for (let i = pre; i < length; i++) {
      const t = (i - pre) / (length - pre)
      const k = 0.9 - 0.75 * t            // brightness falls with time
      lp += (rand() * 2 - 1 - lp) * k
      data[i] = lp * Math.pow(1 - t, 2.4) * 0.6
    }
  }
  return (s.impulse = buf)
}

/**
 * Six seconds of record surface, looped: a faint warm hiss and sparse clicks,
 * now and then a fatter pop. Seamless because nothing straddles the loop point.
 */
export function crackleLoop(ctx: BaseAudioContext): AudioBuffer {
  const s = slot(ctx)
  if (s.crackle) return s.crackle
  const rate = ctx.sampleRate
  const length = Math.floor(rate * 6)
  const buf = ctx.createBuffer(2, length, rate)
  const rand = rng(1933)
  const left = buf.getChannelData(0)
  const right = buf.getChannelData(1)
  // hiss: pinkish, very quiet
  let b0 = 0, b1 = 0
  for (let i = 0; i < length; i++) {
    const w = rand() * 2 - 1
    b0 = 0.97 * b0 + w * 0.03
    b1 = 0.6 * b1 + w * 0.4
    const h = (b0 * 0.5 + b1 * 0.08) * 0.05
    left[i] = h
    right[i] = h * 0.9
  }
  // clicks: Poisson-ish, ~14 a second, each a few-sample decaying spike
  let i = 0
  while (true) {
    i += Math.floor(rate * (0.012 + rand() * 0.13))
    if (i >= length - 400) break
    const big = rand() < 0.04
    const amp = (big ? 0.35 : 0.04 + rand() * 0.1) * (rand() < 0.5 ? -1 : 1)
    const len = big ? 220 : 20 + Math.floor(rand() * 40)
    const pan = rand()
    for (let k = 0; k < len; k++) {
      const v = amp * Math.exp(-k / (len / 5)) * (k % 2 ? -0.6 : 1)
      left[i + k] += v * (1 - pan * 0.5)
      right[i + k] += v * (0.5 + pan * 0.5)
    }
  }
  return (s.crackle = buf)
}

/** The needle landing: a soft low thump with a scuff of grit on top. */
function needleDropBuffer(ctx: BaseAudioContext): AudioBuffer {
  const s = slot(ctx)
  if (s.drop) return s.drop
  const rate = ctx.sampleRate
  const length = Math.floor(rate * 0.35)
  const buf = ctx.createBuffer(1, length, rate)
  const data = buf.getChannelData(0)
  const rand = rng(45)
  for (let i = 0; i < length; i++) {
    const t = i / rate
    const thump = Math.sin(2 * Math.PI * 55 * t) * Math.exp(-t / 0.05) * 0.5
    const grit = (rand() * 2 - 1) * Math.exp(-t / 0.02) * 0.18
    const tick = i < 60 ? (rand() * 2 - 1) * 0.35 * (1 - i / 60) : 0
    data[i] = thump + grit + tick
  }
  return (s.drop = buf)
}

export function playNeedleDrop(dest: AudioNode, volume = 1): void {
  const ctx = dest.context
  const src = ctx.createBufferSource()
  src.buffer = needleDropBuffer(ctx)
  const gain = ctx.createGain()
  gain.gain.value = 0.8 * volume
  src.connect(gain).connect(dest)
  src.onended = () => { src.disconnect(); gain.disconnect() }
  src.start()
}
