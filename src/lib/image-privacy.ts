/**
 * Take what a camera wrote about a photograph out of the file: where it was
 * taken, when, on whose camera. The picture data is copied byte for byte, so
 * nothing is re-encoded and nothing is lost.
 *
 * Pure (no DOM, no Node): the Worker runs it on every upload, because this
 * repository is public and a committed photograph stays in its history.
 *
 * What survives: size, colour profile, animation, and which way up it goes
 * (phones store that in the same block as the location, so a small block
 * holding only that is written back).
 */

/** The file without its metadata, or null when it can't be read well enough to be sure. */
export function stripImageMetadata(bytes: Uint8Array, mime: string): Uint8Array | null {
  try {
    switch (mime) {
      case "image/jpeg": return jpeg(bytes)
      case "image/png": return png(bytes)
      case "image/webp": return webp(bytes)
      case "image/gif": return gif(bytes)
      // Can't be cut without rewriting its offsets: accept only one that carries none.
      case "image/avif": return has(bytes, "Exif") || has(bytes, "rdf+xml") ? null : bytes
      default: return null
    }
  } catch {
    return null
  }
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const startsWith = (b: Uint8Array, at: number, s: string) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0))
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength)

function has(b: Uint8Array, word: string): boolean {
  const first = word.charCodeAt(0)
  for (let i = b.indexOf(first); i >= 0; i = b.indexOf(first, i + 1)) if (startsWith(b, i, word)) return true
  return false
}

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** Which way up (1–8), from a TIFF block; 1 (upright) if it doesn't say. */
function orientationOf(tiff: Uint8Array): number {
  if (tiff.length < 14) return 1
  const v = view(tiff)
  const little = startsWith(tiff, 0, "II")
  if (!little && !startsWith(tiff, 0, "MM")) return 1
  const dir = v.getUint32(4, little)
  if (dir + 2 > tiff.length) return 1
  const count = v.getUint16(dir, little)
  for (let i = 0; i < count; i++) {
    const entry = dir + 2 + i * 12
    if (entry + 12 > tiff.length) break
    if (v.getUint16(entry, little) === 0x0112) {
      const way = v.getUint16(entry + 8, little)
      return way >= 1 && way <= 8 ? way : 1
    }
  }
  return 1
}

/** A TIFF block holding the orientation and nothing else. */
const orientationTiff = (way: number) =>
  Uint8Array.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, way, 0, 0, 0, 0, 0, 0])

function jpeg(b: Uint8Array): Uint8Array | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  const kept: Uint8Array[] = []
  let way = 1
  let i = 2
  for (;;) {
    if (b[i] !== 0xff) return null
    while (b[i + 1] === 0xff) i++ // padding
    const marker = b[i + 1]
    if (marker === undefined) return null
    // End of the picture. Phones append more after it (depth, a second image
    // with a location of its own): none of that is kept.
    if (marker === 0xd9) { kept.push(b.subarray(i, i + 2)); break }
    const size = (b[i + 2] << 8) | b[i + 3]
    let end = i + 2 + size
    if (!(size >= 2) || end > b.length) return null
    const body = i + 4
    if (marker === 0xda) {
      // Compressed data follows, up to the next marker that isn't part of it.
      for (;;) {
        end = b.indexOf(0xff, end)
        if (end < 0 || end + 1 >= b.length) return null
        const next = b[end + 1]
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) end += 2
        else if (next === 0xff) end++
        else break
      }
    }
    const isApp = marker >= 0xe0 && marker <= 0xef
    if (marker === 0xe1 && startsWith(b, body, "Exif\0\0")) way = orientationOf(b.subarray(body + 6, end))
    const keep = marker === 0xe0 && startsWith(b, body, "JFIF")
      || marker === 0xe2 && startsWith(b, body, "ICC_PROFILE")
      || marker === 0xee && startsWith(b, body, "Adobe")
      || !isApp && marker !== 0xfe // a comment
    if (keep) kept.push(b.subarray(i, end))
    i = end
  }
  const parts = [b.subarray(0, 2), ...kept]
  if (way !== 1) {
    const body = join([ascii("Exif\0\0"), orientationTiff(way)])
    // After JFIF's own block if there is one: it has to come first.
    const at = kept[0]?.[1] === 0xe0 ? 2 : 1
    parts.splice(at, 0, Uint8Array.from([0xff, 0xe1, 0, body.length + 2]), body)
  }
  return join(parts)
}

/** Everything a PNG needs to be drawn, and nothing else (text, EXIF and times go). */
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "cICP", "mDCV", "cLLI", "sBIT", "bKGD", "pHYs", "acTL", "fcTL", "fdAT"])

function png(b: Uint8Array): Uint8Array | null {
  const v = view(b)
  const parts = [b.subarray(0, 8)]
  for (let i = 8; ;) {
    if (i + 12 > b.length) return null
    const end = i + 12 + v.getUint32(i)
    if (end > b.length) return null
    const type = String.fromCharCode(...b.subarray(i + 4, i + 8))
    if (PNG_KEEP.has(type)) parts.push(b.subarray(i, end))
    if (type === "IEND") return join(parts)
    i = end
  }
}

function gif(b: Uint8Array): Uint8Array | null {
  /** Past the colour table a flags byte describes. */
  const table = (flags: number) => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0)
  /** Past a run of length-prefixed blocks, or -1 if it runs off the end. */
  const blocks = (at: number) => {
    while (b[at]) at += b[at] + 1
    return at < b.length ? at + 1 : -1
  }
  let i = 13 + table(b[10])
  if (i > b.length) return null
  const parts = [b.subarray(0, i)]
  while (b[i] !== 0x3b) {
    let end = -1, keep = true
    if (b[i] === 0x2c) end = blocks(i + 10 + table(b[i + 9]) + 1)
    else if (b[i] === 0x21) {
      end = blocks(i + 2)
      // Timing and looping stay. Comments, XMP and anything else an editor added go.
      keep = b[i + 1] === 0xf9 || b[i + 1] === 0xff && (startsWith(b, i + 3, "NETSCAPE2.0") || startsWith(b, i + 3, "ANIMEXTS1.0"))
    }
    if (end < 0) return null
    if (keep) parts.push(b.subarray(i, end))
    i = end
  }
  parts.push(b.subarray(i, i + 1)) // the end; whatever follows it is dropped
  return join(parts)
}

function webp(b: Uint8Array): Uint8Array | null {
  const v = view(b)
  const stop = Math.min(b.length, 8 + v.getUint32(4, true))
  const parts: Uint8Array[] = [b.slice(0, 12)]
  let header: Uint8Array | null = null
  for (let i = 12; i + 8 <= stop;) {
    const end = i + 8 + v.getUint32(i + 4, true)
    if (end > b.length) return null
    const next = end + (end & 1) // chunks are padded to an even length
    if (startsWith(b, i, "VP8X")) parts.push(header = b.slice(i, next))
    else if (["VP8 ", "VP8L", "ALPH", "ANIM", "ANMF", "ICCP"].some((t) => startsWith(b, i, t))) {
      parts.push(b.subarray(i, end), new Uint8Array(next - end))
    }
    i = next
  }
  if (parts.length === 1) return null
  if (header) header[8] &= ~0x0c // no longer says it carries EXIF or XMP
  const out = join(parts)
  view(out).setUint32(4, out.length - 8, true)
  return out
}
