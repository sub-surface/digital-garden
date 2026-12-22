// The platter: the turntable's physics.
//
// An <audio> element can't play backwards, slow to a stop or scratch, so for
// those moments we hand the sound to an AudioWorklet that reads the decoded
// track at a signed, hand- or motor-driven velocity (public/scratch-processor.js),
// then hand back. Three things use it:
//   • scratching (MusicPlayer: drag the record),
//   • spin-down on pause (the platter coasts to a stop, pitch falling),
//   • spin-up on play (it comes up to speed, then the element takes over).
//
// One worklet node lives for the whole AudioContext, joined at the music
// graph's effects entry (so all of it gets the filters, reverb and
// visualiser). The current track is decoded once and transferred into it.
// Each use "engages" the platter; a newer engagement supersedes an older one
// mid-flight (scratch during a spin-down, play during a spin-down), and keeps
// the platter's position, as a hand landing on a moving record would.

// Served raw from public/ (NOT bundled): a ?url import of a .js is transformed
// by Vite and breaks registerProcessor() in the worklet scope.
const processorUrl = "/scratch-processor.js"

interface Deck {
  ctx: BaseAudioContext
  node: AudioWorkletNode
  output: AudioNode
  loaded: string | null
  sampleRate: number
  loading: { key: string; done: Promise<boolean> } | null
}

let deck: Deck | null = null
let deckPromise: Promise<Deck | null> | null = null
let reportSeq = 0
/** Bumped by every engagement; a continuation that sees a newer one stops. */
let generation = 0
/** True while the worklet is the one making the sound. */
let engaged = false
/** Normal speed of the platter (pitch fader × 33/45), as a playback rate. */
let platterRate = 1

/** Per-track loudness envelopes (the grooves), kept after the audio is handed off. */
const envelopes = new Map<string, Float32Array>()
const envelopeListeners = new Set<(key: string) => void>()

/** One cache key per track, however the URL was spelled (relative vs currentSrc). */
export function trackKey(url: string): string {
  try { return new URL(url, window.location.href).href } catch { return url }
}

async function ensureDeck(output: AudioNode): Promise<Deck | null> {
  const ctx = output.context
  if (!ctx || !("audioWorklet" in ctx)) return null
  if (deck && deck.ctx !== ctx) {
    deck.node.port.postMessage({ type: "dispose" })
    deck = null
    deckPromise = null
  }
  if (!deckPromise) {
    deckPromise = (async () => {
      try {
        await ctx.audioWorklet.addModule(processorUrl)
        const node = new AudioWorkletNode(ctx, "scratch-processor", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        })
        node.connect(output)
        deck = { ctx, node, output, loaded: null, sampleRate: ctx.sampleRate, loading: null }
        return deck
      } catch (err) {
        if (import.meta.env.DEV) console.error("[platter] worklet failed:", err)
        deckPromise = null
        return null
      }
    })()
  }
  const d = await deckPromise
  if (d && d.output !== output) {
    try { d.node.disconnect() } catch { /* not connected */ }
    d.node.connect(output)
    d.output = output
  }
  return d
}

/** RMS loudness in `bins` slices, normalised so the loudest slice is 1. */
function envelopeOf(channel: Float32Array, bins: number): Float32Array {
  const out = new Float32Array(bins)
  const per = Math.floor(channel.length / bins)
  const stride = Math.max(1, Math.floor(per / 512))   // ~512 reads per slice is plenty
  let peak = 1e-6
  for (let b = 0; b < bins; b++) {
    let sum = 0, n = 0
    for (let i = b * per; i < (b + 1) * per; i += stride) { sum += channel[i] * channel[i]; n++ }
    out[b] = Math.sqrt(sum / Math.max(1, n))
    if (out[b] > peak) peak = out[b]
  }
  for (let b = 0; b < bins; b++) out[b] = Math.pow(out[b] / peak, 0.7)
  return out
}

/** Decode `url` and move it into the worklet, unless it's already there. */
function loadTrack(d: Deck, url: string): Promise<boolean> {
  const key = trackKey(url)
  if (d.loaded === key) return Promise.resolve(true)
  if (d.loading?.key === key) return d.loading.done
  const done = (async () => {
    try {
      const res = await fetch(key, { mode: "cors" })
      if (!res.ok) throw new Error(`audio ${res.status}`)
      const buf = await d.ctx.decodeAudioData(await res.arrayBuffer())
      if (!envelopes.has(key)) {
        envelopes.set(key, envelopeOf(buf.getChannelData(0), 240))
        envelopeListeners.forEach((fn) => fn(key))
      }
      // Copy each channel out and transfer the copies: the worklet then owns
      // the only copy, and the AudioBuffer can be collected.
      const channels: Float32Array[] = []
      for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) channels.push(buf.getChannelData(c).slice())
      if (d.loading?.key !== key) return false   // a newer track won the race
      // A new record on the platter ends whatever the old one was doing.
      generation++
      engaged = false
      d.node.port.postMessage(
        { type: "load", channels, length: buf.length },
        channels.map((ch) => ch.buffer as ArrayBuffer),
      )
      d.loaded = key
      d.sampleRate = buf.sampleRate
      return true
    } catch (err) {
      if (import.meta.env.DEV) console.error("[platter] decode failed:", err)
      return false
    } finally {
      if (d.loading?.key === key) d.loading = null
    }
  })()
  d.loading = { key, done }
  return done
}

function reportPos(d: Deck): Promise<number> {
  const id = ++reportSeq
  return new Promise((resolve) => {
    const timer = setTimeout(() => { d.node.port.removeEventListener("message", onMsg); resolve(NaN) }, 250)
    function onMsg(e: MessageEvent) {
      if (e.data?.type !== "pos" || e.data.id !== id) return
      clearTimeout(timer)
      d.node.port.removeEventListener("message", onMsg)
      resolve(e.data.pos / d.sampleRate)
    }
    d.node.port.addEventListener("message", onMsg)
    d.node.port.start()
    d.node.port.postMessage({ type: "reportPos", id })
  })
}

function waitFor(el: HTMLMediaElement, event: string, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms)
    function done() { clearTimeout(t); el.removeEventListener(event, done); resolve() }
    el.addEventListener(event, done, { once: true })
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Decode the current track into the worklet ahead of time, so scratching and
 * spinning are instant. Safe to call repeatedly; never throws.
 */
export async function prewarmScratch(output: AudioNode | null, url: string | undefined): Promise<void> {
  if (!output || !url) return
  const d = await ensureDeck(output)
  if (d) await loadTrack(d, url)
}

/** True when `url` is already in the worklet, so the platter can act without waiting. */
export function platterReady(url: string): boolean {
  return !!deck && deck.loaded === trackKey(url) && (deck.ctx as AudioContext).state === "running"
}

/** The platter's normal speed: the pitch fader times 33/45. */
export function setPlatterRate(rate: number): void {
  platterRate = rate
}

/** The groove envelope for a track, once it has been decoded. */
export function groovesFor(url: string): Float32Array | undefined {
  return envelopes.get(trackKey(url))
}
export function onGrooves(fn: (key: string) => void): () => void {
  envelopeListeners.add(fn)
  return () => { envelopeListeners.delete(fn) }
}

/** Counts cancelPlatter() calls, for an engagement that hasn't got its place yet. */
let cancels = 0

export interface Platter {
  /** Signed velocity: 1 = forward at normal speed, -1 = reverse, 0 = hold. */
  setVelocity: (v: number, timeConstant?: number) => void
  setVolume: (v: number) => void
  /**
   * Let go. With `resume`, the platter comes back up to speed and the <audio>
   * element takes over at the same point once it has seeked there (the worklet
   * plays until then, so there is no gap). Without, the record stops where it
   * is and the element is parked there.
   */
  release: (audio: HTMLMediaElement, resume: boolean, spinUp?: number) => Promise<void>
}

/**
 * Put a hand (or the motor) on the platter at `startTime` seconds. If it is
 * already turning (a spin-down still coasting), it keeps its place and speed.
 * Null if Web Audio or the worklet aren't available or the track won't decode.
 */
export async function engage(
  output: AudioNode,
  url: string,
  startTime: number,
  volume = 1,
  initialVelocity = 0,
): Promise<Platter | null> {
  const asked = cancels
  const d = await ensureDeck(output)
  if (!d) return null
  const ctx = d.ctx as AudioContext
  if (ctx.state === "suspended") await ctx.resume().catch(() => {})
  if (!(await loadTrack(d, url))) return null
  if (asked !== cancels) return null // called off while getting ready

  const mine = ++generation
  const velParam = d.node.parameters.get("velocity")!
  const gainParam = d.node.parameters.get("gain")!
  gainParam.setValueAtTime(volume, ctx.currentTime)
  if (!engaged) {
    velParam.cancelScheduledValues(ctx.currentTime)
    velParam.setValueAtTime(initialVelocity, ctx.currentTime)
    d.node.port.postMessage({ type: "start", pos: startTime * d.sampleRate })
    engaged = true
  }
  const current = () => mine === generation
  const stop = () => {
    if (!current()) return
    d.node.port.postMessage({ type: "stop" })
    engaged = false
  }

  return {
    setVelocity: (v, tc = 0.004) => {
      if (!current()) return
      velParam.cancelScheduledValues(ctx.currentTime)
      velParam.setTargetAtTime(v, ctx.currentTime, tc)
    },
    setVolume: (v) => gainParam.setTargetAtTime(v, ctx.currentTime, 0.02),
    release: async (audio, resume, spinUp = 0.06) => {
      if (!current()) return
      if (!resume) {
        velParam.cancelScheduledValues(ctx.currentTime)
        velParam.setTargetAtTime(0, ctx.currentTime, 0.01)
        const at = await reportPos(d)
        if (!current()) return
        stop()
        if (Number.isFinite(at)) audio.currentTime = at
        return
      }
      const rate = platterRate
      velParam.cancelScheduledValues(ctx.currentTime)
      velParam.setTargetAtTime(rate, ctx.currentTime, spinUp)
      const now = await reportPos(d)
      if (!current()) return
      if (!Number.isFinite(now)) {
        stop()
        await audio.play().catch(() => {})
        return
      }
      // Seek the element ahead of the platter, then start it the moment the
      // platter gets there. Spinning up from rest takes a while to cover the
      // lead, so it's longer then.
      const lead = (spinUp > 0.1 ? 0.6 : 0.35) * rate
      const target = now + lead
      audio.currentTime = target
      await waitFor(audio, "seeked", 1500)
      for (let k = 0; k < 30; k++) {
        if (!current()) return
        const at = await reportPos(d)
        if (!Number.isFinite(at) || at >= target - 0.008) break
        await sleep(Math.max(2, ((target - at) / rate) * 1000 - 4))
      }
      if (!current()) return
      await audio.play().catch(() => {})
      stop()
    },
  }
}

/**
 * Pause, the way a turntable does: the platter coasts to a stop, the pitch
 * sliding down with it, then the element is parked where it stopped.
 * Returns false (doing nothing) if the platter isn't ready for this track.
 */
export function spinDown(output: AudioNode, audio: HTMLMediaElement, volume: number): boolean {
  const url = audio.currentSrc || audio.src
  if (!url || !platterReady(url) || audio.paused) return false
  const from = audio.currentTime
  void engage(output, url, from, volume, platterRate).then((p) => {
    if (!p) { audio.pause(); return }
    audio.pause()
    p.setVelocity(0, 0.28)
    const mine = generation
    setTimeout(() => {
      if (mine === generation) void p.release(audio, false)
    }, 1300)
  })
  return true
}

/**
 * Take the motor off, whatever it was doing. A pause while the platter is still
 * coming up to speed has nothing to coast from (the element hasn't started), so
 * spinDown declines it; without this the spin-up would finish and start the
 * track with the player showing paused.
 */
export function cancelPlatter(): void {
  cancels++
  generation++
  if (engaged) deck?.node.port.postMessage({ type: "stop" })
  engaged = false
}

/**
 * Play, the way a turntable does: the platter comes up to speed from rest
 * (or from wherever a spin-down had got to), then the element takes over.
 * Resolves false if the platter isn't ready (caller just plays).
 */
export async function spinUp(output: AudioNode, audio: HTMLMediaElement, volume: number): Promise<boolean> {
  const url = audio.currentSrc || audio.src
  if (!url || !platterReady(url)) return false
  const p = await engage(output, url, audio.currentTime, volume, 0)
  if (!p) return false
  await p.release(audio, true, 0.16)
  return true
}
