/**
 * Two things a note can point at: a photograph (published resized, with smaller
 * copies) and a moment in a track (`music:Eden@1:32`).
 */
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import sharp from "sharp"
import { publishMedia } from "./images"
import { sizedImage, sizedUrl } from "../src/lib/images"
import { parseMarkdown } from "../src/lib/markdown"
import { pipelineHost, setPipelineHost } from "../src/lib/pipeline-host"
import { stripImageMetadata } from "../src/lib/image-privacy"
import { readGrooves, readTempo } from "../src/lib/grooves"
import { FACES, grooveRadius, progressAt, turnSeconds } from "../src/components/ui/music/record"
import { findTrack, formatMoment, parseMusicHref, splitMoment } from "../src/lib/musicLink"

// --- Addresses
assert.equal(sizedUrl("/content/Media/Eating Plus, 2.jpg", 640), "/content/Media/_sized/Eating%20Plus%2C%202.jpg.640.webp")
assert.equal(sizedUrl("/content/Media/Eating%20Plus.jpg", 640), "/content/Media/_sized/Eating%20Plus.jpg.640.webp")
for (const src of ["https://example.org/a.jpg", "/content/Media/a.gif", "/og/a.jpg"]) assert.deepEqual(sizedImage(src, "1px"), { src })
assert.match(sizedImage("/content/Media/a.jpg", "1px", 1600).srcSet!, /1280w, \S+\.1920\.webp 1600w$/, "the widest copy names its real width")

// --- What a camera wrote comes out of an upload; the picture itself isn't touched
async function privacy() {
  const noise = sharp({ create: { width: 60, height: 40, channels: 3, background: "#345", noise: { type: "gaussian", mean: 128, sigma: 40 } } })
  const base = await noise.png().toBuffer()
  const gps = { IFD0: { Make: "Phone", Copyright: "Someone" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" } }
  const marks = ["Phone", "Someone", "GPS", "http://ns.adobe.com", "rdf"]
  const located = () => sharp(base).withExif(gps).withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF/></x:xmpmeta>')
  const files = {
    "image/jpeg": await located().withMetadata({ orientation: 6 }).withExif({ ...gps, IFD0: { ...gps.IFD0, Orientation: "6" } }).jpeg({ progressive: true }).toBuffer(),
    "image/png": await located().png().toBuffer(),
    "image/webp": await located().webp().toBuffer(),
  }
  for (const [mime, file] of Object.entries(files)) {
    assert.ok((await sharp(file).metadata()).exif, `${mime}: the fixture has metadata to lose`)
    // A phone appends a second picture, with a location of its own, after the first.
    const clean = Buffer.from(stripImageMetadata(mime === "image/jpeg" ? Buffer.concat([file, file]) : file, mime)!)
    const meta = await sharp(clean).metadata()
    assert.equal(meta.xmp, undefined, `${mime}: XMP is gone`)
    for (const m of marks) assert.ok(!clean.includes(m), `${mime}: no “${m}” left`)
    assert.ok((await sharp(clean).raw().toBuffer()).equals(await sharp(file).raw().toBuffer()), `${mime}: same pixels`)
    if (mime === "image/jpeg") assert.equal(meta.orientation, 6, "still the right way up")
    else assert.equal(meta.exif, undefined, `${mime}: no EXIF`)
    assert.equal(stripImageMetadata(file.subarray(0, 90), mime), null, `${mime}: a file that can't be read is refused`)
  }
  // An animated GIF with a comment, an XMP block and something tacked on the end.
  const frames = await sharp(await sharp({ create: { width: 20, height: 40, channels: 3, background: "#345", noise: { type: "gaussian", mean: 128, sigma: 40 } } }).png().toBuffer()).gif().toBuffer()
  const film = await sharp([frames, frames], { join: { animated: true } }).resize(20, 20, { fit: "fill" }).gif({ loop: 3, delay: [100, 200] }).toBuffer()
  const block = (label: number, ...chunks: string[]) => Buffer.concat([Buffer.from([0x21, label]), ...chunks.map((c) => Buffer.concat([Buffer.from([c.length]), Buffer.from(c)])), Buffer.from([0])])
  const start = 13 + (film[10] & 0x80 ? 3 << ((film[10] & 7) + 1) : 0)
  const noted = Buffer.concat([film.subarray(0, start), block(0xfe, "Phone GPS"), block(0xff, "XMP DataXMP", "<rdf:RDF GPS"), film.subarray(start), Buffer.from("GPS")])
  const plain = Buffer.from(stripImageMetadata(noted, "image/gif")!)
  for (const m of marks) assert.ok(!plain.includes(m), `image/gif: no “${m}” left`)
  const [was, is] = await Promise.all([film, plain].map((f) => sharp(f, { animated: true }).metadata()))
  assert.deepEqual([is.pages, is.loop, is.delay], [was.pages, was.loop, was.delay], "still moves as it did")
  assert.ok((await sharp(plain, { animated: true }).raw().toBuffer()).equals(await sharp(film, { animated: true }).raw().toBuffer()), "image/gif: same pixels")
  assert.equal(stripImageMetadata(film.subarray(0, film.length - 30), "image/gif"), null, "image/gif: cut short, refused")

  assert.equal(stripImageMetadata(await located().avif().toBuffer(), "image/avif"), null, "an AVIF with a location is refused")
  assert.ok(stripImageMetadata(await sharp(base).avif().toBuffer(), "image/avif"), "a plain one is fine")
}

// --- The record: tempo, grooves, and where a hand lands on each face
async function record() {
  const rate = 11025
  /** A kick on each beat, hats between them, and a bar's rest now and then. */
  const drums = (bpm: number, secs: number) => {
    const x = new Float32Array(rate * secs)
    for (let k = 0, at = 0; (at = Math.round((k * 30 * rate) / bpm)) < x.length - 2000; k++) {
      if (k % 128 > 119) continue
      for (let i = 0; i < 1200; i++) x[at + i] += k % 2 ? (Math.sin(i * i) * 0.3) * Math.exp(-i / 90) : Math.sin(i * 0.035) * Math.exp(-i / 400)
    }
    return x
  }
  for (const bpm of [161, 110]) assert.equal((await readTempo(drums(bpm, 90), rate)).bpm, bpm, `hears ${bpm} bpm`)
  const loose = new Float32Array(rate * 60)
  for (let at = 0, seed = 7; at < loose.length - 1200; at += 1500 + (seed = (seed * 16807) % 2147483647) % 9000) {
    for (let i = 0; i < 1000; i++) loose[at + i] += Math.sin(i * 0.035) * Math.exp(-i / 300)
  }
  assert.equal((await readTempo(loose, rate)).bpm, null, "hits at no particular time have no tempo")

  const g = await readGrooves(drums(120, 20), rate)
  assert.ok(Math.abs(g.low.length * g.step - 20) < 0.05, "the slices cover the track")
  const at = (band: Uint8Array, sec: number) => band[Math.floor(sec / g.step) + 1]
  assert.ok(at(g.low, 4) > 150 && at(g.low, 4.45) < 40, "the kick is in the low band, on the beat")

  assert.equal(turnSeconds("score", 160), 6, "four bars to a turn")
  for (const face of ["score", "pressing", "disc"] as const) {
    for (const p of [0, 0.3, 1]) assert.ok(Math.abs(progressAt(grooveRadius(p, face), face)! - p) < 1e-9, `${face}: the needle lands where it was dropped`)
    assert.equal(progressAt(FACES[face].label - 0.01, face), null, `${face}: the label isn't music`)
  }
  assert.ok(grooveRadius(0, "disc") < grooveRadius(1, "disc"), "a disc plays outwards")
}

await privacy()
await record()

// --- Publishing: a sideways 3000×2000 photograph, a small one, a GIF, one held back
const dir = mkdtempSync(join(tmpdir(), "garden-images-"))
try {
  const [from, to, cache] = ["from", "to", "cache"].map((d) => join(dir, d))
  mkdirSync(join(from, "album"), { recursive: true })
  const photo = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: "#345" } })
  await photo(3000, 2000).withMetadata({ orientation: 6 }).jpeg().toFile(join(from, "album", "Big One.jpg"))
  await photo(300, 200).png().toFile(join(from, "small.png"))
  await photo(40, 30).withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" } }).jpeg({ quality: 20 }).toFile(join(from, "phone.jpg"))
  assert((await sharp(join(from, "phone.jpg")).metadata()).exif, "the fixture carries a location")
  await photo(8, 8).gif().toFile(join(from, "loop.gif"))
  await photo(300, 200).jpeg().toFile(join(from, "daily-secret.jpg"))
  const held = new Set(["daily-secret.jpg"])

  const first = await publishMedia(from, to, cache, held)
  assert.deepEqual(first.sizes, { "album/Big One.jpg": { width: 1707, height: 2560 }, "phone.jpg": { width: 40, height: 30 }, "small.png": { width: 300, height: 200 } }, "sizes are as served: upright and capped")
  const big = await sharp(join(to, "album", "Big One.jpg")).metadata()
  assert.deepEqual([big.width, big.height, big.orientation, big.exif], [1707, 2560, undefined, undefined], "turned upright, metadata gone")
  assert.equal((await sharp(join(to, "phone.jpg")).metadata()).exif, undefined, "a small photograph loses its location too")
  assert.deepEqual(readdirSync(join(to, "_sized", "album")).sort(), ["1280", "1920", "640"].map((w) => `Big One.jpg.${w}.webp`))
  assert.equal((await sharp(join(to, "_sized", "small.png.640.webp")).metadata()).width, 300, "never enlarged")
  assert.equal(statSync(join(to, "loop.gif")).size, statSync(join(from, "loop.gif")).size)
  assert(!readdirSync(to, { recursive: true }).some((f) => String(f).includes("secret")), "a held-back picture is not published in any size")
  assert.equal((await publishMedia(from, to, cache, held)).made, 0, "the second run comes from the cache")
} finally {
  rmSync(dir, { recursive: true, force: true })
}

// --- In a note: the first picture loads at once, the rest wait. (CI tests before
// it builds, so the sizes come from here and not from public/.)
const host = pipelineHost()
setPipelineHost({
  ...host,
  manifest: <T>(file: string, fallback: T) =>
    file === "image-dimensions.json" ? ({ "/content/Media/a b.jpg": { width: 2560, height: 1700 } } as T) : host.manifest(file, fallback),
})
const { html } = await parseMarkdown("![[a b.jpg]]\n\n![a](</content/Media/a b.jpg>)\n\n![new](</content/Media/uncommitted.jpg>)")
setPipelineHost(host)
const imgs = html.match(/<img[^>]*>/g)!
assert.equal(imgs.length, 3)
assert(!/loading=/.test(imgs[0]) && /loading="lazy"/.test(imgs[1]))
for (const img of imgs.slice(0, 2)) assert.match(img, /srcset="\/content\/Media\/_sized\/a%20b\.jpg\.640\.webp 640w, \S+ 1280w, \S+ 1920w"/)
assert(!/srcset/.test(imgs[2]), "a picture the build hasn't measured has no copies to offer")

// --- Moments
assert.deepEqual(splitMoment("hello@1:32"), { name: "hello", at: 92 })
assert.deepEqual(splitMoment("hello@92s"), { name: "hello", at: 92 })
assert.deepEqual(splitMoment("hello@1:02:03"), { name: "hello", at: 3723 })
assert.deepEqual(splitMoment("me@home"), { name: "me@home", at: null })
assert.deepEqual(parseMusicHref("music:Red%20Letter%20Day@0:10"), { name: "Red Letter Day", at: 10 })
assert.equal(parseMusicHref("/music"), null)
assert.deepEqual([0, 92, 3723].map(formatMoment), ["0:00", "1:32", "1:02:03"])
const shelf = [{ title: "ultrakilla (Mix)", slug: "music/a" }, { title: "ultrakilla", slug: "music/b" }, { title: "Sweden [Mix]", slug: "music/six-ways" }, { title: "x (1)" }, { title: "x (2)" }]
assert.deepEqual(["ULTRAKILLA", "sweden", "six-ways", "x", "gone", ""].map((n) => findTrack(shelf, n)), [1, 2, 2, -1, -1, -1])
assert.match((await parseMarkdown("```telescopic\n- a\n\t- [Hello](music:hello@1:32)\n```")).html, /<a href="music:hello@1:32"[^>]*>Hello<\/a>/)

// --- The notes themselves: a moment must be inside its track; a missing track is reported
const tracks = JSON.parse(readFileSync("public/music.json", "utf8")) as { title: string; slug: string; duration?: number }[]
const missing: string[] = []
for (const file of readdirSync("content", { recursive: true }).map(String).filter((f) => /\.mdx?$/.test(f) && !/^(Misc|templates|private)\b/.test(f))) {
  for (const [, href] of readFileSync(join("content", file), "utf8").matchAll(/\]\(<?(music:[^)>]+)>?\)/g)) {
    const { name, at } = parseMusicHref(href)!
    const track = tracks[findTrack(tracks, name)]
    if (!track) missing.push(`${file} → ${name}`)
    else if (at !== null && track.duration) assert(at < track.duration, `${file}: ${href} is past the end of the track (${formatMoment(track.duration)})`)
  }
}
if (missing.length) console.warn(`  music links to tracks that aren't in the library: ${missing.join(", ")}`)
console.log("images and music links: ok")
