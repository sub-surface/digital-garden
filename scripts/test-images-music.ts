/**
 * Two things a note can point at: a photograph (published resized, with smaller
 * copies) and a moment in a track (`music:Eden@1:32`).
 */
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import sharp from "sharp"
import { publishMedia } from "./images"
import { sizedImage, sizedUrl } from "../src/lib/images"
import { parseMarkdown } from "../src/lib/markdown"
import { findTrack, formatMoment, parseMusicHref, splitMoment } from "../src/lib/musicLink"

// --- Addresses
assert.equal(sizedUrl("/content/Media/Eating Plus, 2.jpg", 640), "/content/Media/_sized/Eating%20Plus%2C%202.jpg.640.webp")
assert.equal(sizedUrl("/content/Media/Eating%20Plus.jpg", 640), "/content/Media/_sized/Eating%20Plus.jpg.640.webp")
for (const src of ["https://example.org/a.jpg", "/content/Media/a.gif", "/og/a.jpg"]) assert.deepEqual(sizedImage(src, "1px"), { src })
assert.match(sizedImage("/content/Media/a.jpg", "1px", 1600).srcSet!, /1280w, \S+\.1920\.webp 1600w$/, "the widest copy names its real width")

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

// --- In a note: the first picture loads at once, the rest wait; every copy it offers exists
const dims = JSON.parse(readFileSync("public/image-dimensions.json", "utf8")) as Record<string, { width: number }>
const [wide] = Object.entries(dims).find(([src, d]) => d.width > 1920 && /\.jpe?g$/i.test(src))!
const { html } = await parseMarkdown(`![[${wide.slice("/content/Media/".length)}]]\n\n![a](<${wide}>)`)
const imgs = html.match(/<img[^>]*>/g)!
assert.equal(imgs.length, 2)
assert(!/loading=/.test(imgs[0]) && /loading="lazy"/.test(imgs[1]))
for (const img of imgs) {
  const urls = /srcset="([^"]+)"/.exec(img)![1].split(", ").map((part) => part.split(" ")[0])
  assert.equal(urls.length, 3)
  for (const url of urls) assert(existsSync(join("public", decodeURIComponent(url))), `${url} was not made`)
}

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

// --- The notes as built: a moment must be inside its track; a missing track is reported
const tracks = JSON.parse(readFileSync("public/music.json", "utf8")) as { title: string; slug: string; duration?: number }[]
const missing: string[] = []
for (const file of readdirSync("public/notes", { recursive: true }).map(String).filter((f) => f.endsWith(".json"))) {
  const note = JSON.parse(readFileSync(join("public/notes", file), "utf8")) as { html?: string }
  for (const [, href] of (note.html ?? "").matchAll(/href="(music:[^"]*)"/g)) {
    const { name, at } = parseMusicHref(href)!
    const track = tracks[findTrack(tracks, name)]
    if (!track) missing.push(`${file.replace(/\.json$/, "")} → ${name}`)
    else if (at !== null && track.duration) assert(at < track.duration, `${file}: ${href} is past the end of the track (${formatMoment(track.duration)})`)
  }
}
if (missing.length) console.warn(`  music links to tracks that aren't in the library: ${missing.join(", ")}`)
console.log("images and music links: ok")
