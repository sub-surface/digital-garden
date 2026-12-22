import { beforeEach, expect, it, vi } from "vitest"

// A platter that answers as public/scratch-processor.js does.
let posted: { type: string }[]
beforeEach(() => {
  vi.resetModules()
  posted = []
  class Port {
    private started = 0
    private heard = new Set<(e: { data: unknown }) => void>()
    addEventListener(_: string, fn: (e: { data: unknown }) => void) { this.heard.add(fn) }
    removeEventListener(_: string, fn: (e: { data: unknown }) => void) { this.heard.delete(fn) }
    start() {}
    postMessage(m: { type: string; id?: number }) {
      posted.push(m)
      if (m.type === "start") this.started = Date.now()
      if (m.type === "reportPos") setTimeout(() => {
        const e = { data: { type: "pos", id: m.id, pos: ((Date.now() - this.started) / 1000) * 48_000 } }
        this.heard.forEach((fn) => fn(e))
      }, 0)
    }
  }
  const param = { value: 0, cancelScheduledValues() {}, setTargetAtTime() {}, setValueAtTime() {}, linearRampToValueAtTime() {} }
  vi.stubGlobal("AudioWorkletNode", class { port = new Port(); parameters = { get: () => param }; connect() {} disconnect() {} })
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array(8)))
})

it("doesn't start a track that was paused while the platter was still coming up to speed", async () => {
  const { cancelPlatter, platterReady, prewarmScratch, spinUp } = await import("./scratchEngine")
  const ctx = {
    sampleRate: 48_000, currentTime: 0, state: "running", resume: async () => {},
    audioWorklet: { addModule: async () => {} },
    decodeAudioData: async () => ({ numberOfChannels: 1, length: 4800, sampleRate: 48_000, getChannelData: () => new Float32Array(4800) }),
  }
  const output = { context: ctx } as unknown as AudioNode
  const url = "http://localhost/a.mp3"
  await prewarmScratch(output, url)
  expect(platterReady(url)).toBe(true)

  const make = () => {
    const audio = Object.assign(new EventTarget(), { currentSrc: url, src: url, currentTime: 0, paused: true, play: vi.fn(async () => {}), pause: vi.fn() })
    return audio as unknown as HTMLMediaElement & { play: ReturnType<typeof vi.fn> }
  }
  const played = make()
  const first = spinUp(output, played, 1)
  setTimeout(() => played.dispatchEvent(new Event("seeked")), 60)
  await first
  expect(played.play).toHaveBeenCalled() // left alone, it does start

  // Paused before the platter was even engaged (the audio was waking up).
  const early = make()
  const none = spinUp(output, early, 1)
  cancelPlatter()
  expect(await none).toBe(false)
  expect(early.play).not.toHaveBeenCalled()

  const paused = make()
  const second = spinUp(output, paused, 1)
  await new Promise((r) => setTimeout(r, 10))
  cancelPlatter()
  setTimeout(() => paused.dispatchEvent(new Event("seeked")), 60)
  await second
  expect(paused.play).not.toHaveBeenCalled()
  expect(posted.at(-1)?.type).toBe("stop")
})
