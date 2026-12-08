/**
 * The music, as seen from outside React: what's playing, and the beat.
 *
 * MusicContext registers its source once the audio graph exists (after the
 * first click). Everything that wants to move with the music (the background,
 * glorp, the prompt) reads it here instead of subscribing to the music context,
 * so none of them re-render with the player.
 *
 * The beat detector is deliberately tiny: a 150 Hz low-pass feeds a small
 * analyser with no smoothing (MusicContext builds it), and each frame we take
 * the RMS of its time-domain window (no FFT) against a running mean. A kick
 * is a jump well above the mean. `samplePulse(now)` returns an envelope that
 * leaps to 1 on a kick and decays over ~150 ms. It is cached per frame
 * timestamp, so the background and glorp sampling in the same frame cost one
 * read. Nothing runs unless something samples, and only while music plays.
 */

export interface MusicSource {
  /** Low-passed, unsmoothed analyser for the beat. */
  beat: AnalyserNode
  playing: () => boolean
  /** Title of the current track, or null. */
  song: () => string | null
}

let source: MusicSource | null = null
let buffer: Float32Array<ArrayBuffer> | null = null

export function registerMusicSource(next: MusicSource | null): void {
  source = next
  buffer = next ? new Float32Array(next.beat.fftSize) : null
}

/** The song playing right now, or null when paused or silent. */
export function nowPlaying(): string | null {
  return source?.playing() ? source.song() : null
}

let lastT = -1
let pulse = 0
let mean = 0
let lastBeat = -Infinity
const listeners = new Set<() => void>()

/** Fires on each detected kick (from inside whichever sampler noticed it). */
export function onBeat(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

/** The beat envelope for this frame, 0..1. Call once per animation frame. */
export function samplePulse(now: number): number {
  if (now === lastT) return pulse
  const dt = lastT < 0 ? 16 : Math.min(100, now - lastT)
  lastT = now
  pulse *= Math.exp(-dt / 150)
  if (!source || !buffer || !source.playing()) {
    mean = 0
    return pulse
  }
  source.beat.getFloatTimeDomainData(buffer)
  let sum = 0
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i]
  const level = Math.sqrt(sum / buffer.length)
  // ~0.7 s running mean: the "groove" a kick stands out from.
  mean += (level - mean) * (1 - Math.exp(-dt / 700))
  if (level > mean * 1.4 + 0.012 && now - lastBeat > 260) {
    lastBeat = now
    pulse = Math.min(1, 0.55 + (level / Math.max(mean, 1e-3) - 1.4) * 0.6)
    listeners.forEach((fn) => fn())
  }
  return pulse
}
