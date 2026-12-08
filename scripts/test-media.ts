import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { musicAssetUrl } from "../src/lib/musicAsset"
import { handleMusicAsset } from "../src/worker/media"
import { addSecurityHeaders } from "../src/worker/security"
import type { RouteCtx } from "../src/worker/types"
import { videoEmbedFromUrl, VIDEO_FRAME_HOSTS } from "../src/lib/videoEmbed"
import { parseMarkdown } from "../src/lib/markdown"
import {
  DEFAULT_MUSIC_EFFECTS,
  HIGHPASS_RANGE,
  LOWPASS_RANGE,
  equalPowerCurves,
  freqFromSlider,
  normalizeMusicEffects,
  sliderFromFreq,
} from "../src/components/ui/music/musicEffects"

const r2 = "https://pub-1c8f47f651264c60ac3e99705b46795e.r2.dev"
assert.equal(musicAssetUrl(`${r2}/audio/sunaku.mp3`), "/api/music/audio/sunaku.mp3")
assert.equal(musicAssetUrl(`${r2}/covers/sunaku.webp`), "/api/music/covers/sunaku.webp")
assert.equal(musicAssetUrl("https://example.com/elsewhere.mp3"), "https://example.com/elsewhere.mp3")

assert.deepEqual(normalizeMusicEffects(null), DEFAULT_MUSIC_EFFECTS)
assert.deepEqual(normalizeMusicEffects({
  eqEnabled: true,
  eqGains: [99, -99, 2, Number.NaN, 4],
  highpassHz: 5_000,
  lowpassHz: 100,
  crossfadeSeconds: 99,
  reverb: 7,
  crackle: "yes",
}), {
  eqEnabled: true,
  eqGains: [12, -12, 2, 0, 4],
  highpassHz: 4_000,
  lowpassHz: 150,
  crossfadeSeconds: 8,
  reverb: 1,
  crackle: false,
})
// The deck's filter sliders are logarithmic and round-trip at the ends.
assert.equal(freqFromSlider(0, HIGHPASS_RANGE), 20)
assert.equal(freqFromSlider(1, LOWPASS_RANGE), 20_000)
assert(Math.abs(sliderFromFreq(freqFromSlider(0.5, LOWPASS_RANGE), LOWPASS_RANGE) - 0.5) < 0.01)
const curves = equalPowerCurves(5)
assert.equal(curves.fadeIn[0], 0)
assert(Math.abs(curves.fadeIn[4] - 1) < 1e-6)
assert(Math.abs(curves.fadeOut[0] - 1) < 1e-6)
assert(Math.abs(curves.fadeOut[4]) < 1e-6)
for (let index = 0; index < curves.fadeIn.length; index++) {
  const combinedPower = curves.fadeIn[index] ** 2 + curves.fadeOut[index] ** 2
  assert(Math.abs(combinedPower - 1) < 1e-6, "crossfade must preserve equal power")
}

const security = new Headers()
addSecurityHeaders(security)
assert.match(
  security.get("Content-Security-Policy") ?? "",
  /font-src 'self' data:(;|$)/,
  "fonts are self-hosted (public/fonts): font-src stays same-origin",
)

// Self-hosted fonts: every preload in index.html must point at a real file,
// or the browser fetches nothing and the page paints in fallback fonts again.
const indexHtml = readFileSync(join(import.meta.dirname, "..", "index.html"), "utf-8")
const preloads = [...indexHtml.matchAll(/rel="preload" href="\/fonts\/([^"]+)"/g)].map((m) => m[1])
assert(preloads.length >= 2, "index.html must preload the above-the-fold fonts")
for (const file of preloads) {
  assert(existsSync(join(import.meta.dirname, "..", "public", "fonts", file)), `preloaded font missing: ${file}`)
}

// Video embeds: the CSP must allow every player host videoEmbed.ts emits, or
// the iframes are silently blocked in production (they were, until 2026-10).
const csp = security.get("Content-Security-Policy") ?? ""
for (const host of VIDEO_FRAME_HOSTS) {
  assert(csp.includes(host), `CSP frame-src must allow ${host}`)
}
assert.equal(videoEmbedFromUrl("https://www.youtube.com/watch?v=C-M2hs3sXGo&t=3")?.src, "https://www.youtube-nocookie.com/embed/C-M2hs3sXGo")
assert.equal(videoEmbedFromUrl("https://youtu.be/C-M2hs3sXGo")?.id, "C-M2hs3sXGo")
assert.equal(videoEmbedFromUrl("https://www.youtube-nocookie.com/embed/C-M2hs3sXGo?rel=0")?.id, "C-M2hs3sXGo")
assert.equal(videoEmbedFromUrl("https://www.youtube.com/shorts/abcdef123")?.id, "abcdef123")
assert.equal(videoEmbedFromUrl("https://vimeo.com/76979871")?.src, "https://player.vimeo.com/video/76979871")
assert.equal(videoEmbedFromUrl("https://www.youtube.com/@newplace2frown"), null)
assert.equal(videoEmbedFromUrl("https://example.com/watch?v=C-M2hs3sXGo"), null)
assert.equal(videoEmbedFromUrl("Media/photo.jpg"), null)

{
  // `![](youtube)` — the syntax content/ uses — must become a player, alone in
  // its paragraph (no <div> inside <p>), not a broken <img>.
  const { html } = await parseMarkdown("![How Not To Be Seen](https://www.youtube.com/watch?v=C-M2hs3sXGo)\n")
  assert.match(html, /<div class="video-embed"><iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/C-M2hs3sXGo"/)
  assert.doesNotMatch(html, /<img/)
  assert.doesNotMatch(html, /<p>\s*<div/)
  const inline = (await parseMarkdown("See ![clip](https://youtu.be/C-M2hs3sXGo) here.\n")).html
  assert.match(inline, /<span class="video-embed"><iframe/)
}

const originalFetch = globalThis.fetch
let upstreamUrl = ""
let upstreamRange = ""
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  upstreamUrl = String(input)
  upstreamRange = new Headers(init?.headers).get("Range") ?? ""
  return new Response("audio", {
    status: 206,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Range": "bytes 0-4/5",
      "Accept-Ranges": "bytes",
    },
  })
}) as typeof fetch

try {
  const request = new Request("https://os.subsurfaces.net/api/music/audio/sunaku.mp3", {
    headers: { Range: "bytes=0-4" },
  })
  const response = await handleMusicAsset({
    request,
    match: ["/api/music/audio/sunaku.mp3", "audio", "sunaku.mp3"],
  } as RouteCtx)

  assert.equal(upstreamUrl, `${r2}/audio/sunaku.mp3`)
  assert.equal(upstreamRange, "bytes=0-4")
  assert.equal(response.status, 206)
  assert.equal(response.headers.get("Content-Range"), "bytes 0-4/5")
  assert.match(response.headers.get("Cache-Control") ?? "", /stale-while-revalidate/)
} finally {
  globalThis.fetch = originalFetch
}

console.log("Music assets stay same-origin, range-aware, and CSP-compatible.")
