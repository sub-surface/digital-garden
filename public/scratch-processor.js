// AudioWorkletProcessor for turntable scratching.
//
// ONE long-lived node per AudioContext (see src/lib/scratchEngine.ts, which
// also uses it to spin the platter down on pause and up on play). The
// decoded track is transferred in once per track ("load"); each scratch is then
// just "start" at a position and "stop", so a scratch costs no copying at all.
// (Until 2026-12-08 every scratch built a new node and structured-cloned the
// whole track into it, ~100 MB for a five-minute song, and the old nodes were
// never told to stop, so each scratch leaked a running processor.)
//
// While active it reads the buffer at a signed `velocity` (samples advanced per
// output sample): forward and reverse at any speed, linearly interpolated. Slow
// hand → pitched down, fast → pitched up. Start and stop fade over ~6 ms so the
// hand-over to and from the <audio> element doesn't click. Idle, it outputs
// silence and does no work.
class ScratchProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      // signed playback speed: 1 = normal forward, -1 = normal reverse, 0 = hold
      { name: "velocity", defaultValue: 0, automationRate: "a-rate" },
      // overall gain (matches the player's volume)
      { name: "gain", defaultValue: 1, automationRate: "k-rate" },
    ]
  }

  constructor() {
    super()
    this.channels = []      // Float32Array per channel
    this.length = 0
    this.pos = 0            // fractional read position in samples
    this.smoothVel = 0
    this.active = false
    this.fade = 0           // 0..1 envelope for start/stop
    this.fadeStep = 1 / (sampleRate * 0.006)
    this.disposed = false
    this.pending = null
    this.port.onmessage = (e) => {
      const d = e.data
      if (d.type === "load") {
        // A new track while the old one is still sounding (a spin-down
        // coasting): let it fade out first, then swap.
        this.active = false
        if (this.fade > 0) this.pending = d
        else this.swap(d)
      } else if (d.type === "start") {
        if (this.pending) this.swap(this.pending)
        this.pos = this.clamp(d.pos)
        this.smoothVel = 0
        this.active = true
      } else if (d.type === "stop") {
        this.active = false
      } else if (d.type === "reportPos") {
        this.port.postMessage({ type: "pos", id: d.id, pos: this.pos })
      } else if (d.type === "dispose") {
        this.disposed = true
        this.channels = []
      }
    }
  }

  swap(d) {
    this.channels = d.channels
    this.length = d.length
    this.pos = 0
    this.fade = 0
    this.pending = null
  }

  clamp(p) {
    return Math.max(0, Math.min(this.length - 1, p || 0))
  }

  process(_inputs, outputs, params) {
    if (this.disposed) return false
    if (this.pending && this.fade <= 0) this.swap(this.pending)
    const out = outputs[0]
    if (!this.channels.length || this.length < 2 || (!this.active && this.fade <= 0)) {
      for (let c = 0; c < out.length; c++) out[c].fill(0)
      return true
    }
    const velArr = params.velocity
    const g = params.gain[0]
    const frames = out[0].length
    const nCh = out.length
    const target = this.active ? 1 : 0

    for (let i = 0; i < frames; i++) {
      const targetVel = velArr.length > 1 ? velArr[i] : velArr[0]
      // Glide toward the target so abrupt hand jumps don't click. The main
      // thread already pre-smooths, so this can stay snappy.
      this.smoothVel += (targetVel - this.smoothVel) * 0.35
      if (this.fade < target) this.fade = Math.min(target, this.fade + this.fadeStep)
      else if (this.fade > target) this.fade = Math.max(target, this.fade - this.fadeStep)

      const p = this.pos
      const i0 = Math.floor(p)
      const frac = p - i0
      const i1 = i0 + 1
      const amp = g * this.fade

      for (let c = 0; c < nCh; c++) {
        const buf = this.channels[Math.min(c, this.channels.length - 1)]
        const s0 = i0 >= 0 && i0 < this.length ? buf[i0] : 0
        const s1 = i1 >= 0 && i1 < this.length ? buf[i1] : 0
        out[c][i] = (s0 + (s1 - s0) * frac) * amp
      }

      this.pos += this.smoothVel
      // clamp / stall at the buffer ends
      if (this.pos < 0) { this.pos = 0; this.smoothVel = 0 }
      else if (this.pos >= this.length - 1) { this.pos = this.length - 1; this.smoothVel = 0 }
    }
    return true
  }
}

registerProcessor("scratch-processor", ScratchProcessor)
