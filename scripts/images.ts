/**
 * Publish content/Media: photographs resized, everything else copied.
 *
 * Each JPEG/PNG/WebP goes out at its own address capped at SERVED_MAX (turned
 * upright, metadata stripped), with WebP copies in `_sized/` for srcset; see
 * src/lib/images.ts for the names. Results are kept in node_modules/.cache, so
 * only new or changed pictures cost anything after the first run.
 */
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { createHash } from "crypto"
import sharp from "sharp"
import { CARD_WIDTHS, SERVED_MAX, SIZED_DIR, WIDE_WIDTH } from "../src/lib/images"

/** Bump when the settings below change, to drop the cached copies. */
const VERSION = 5
/** A picture within SERVED_MAX is still re-encoded if it is heavier than this. */
const HEAVY_BYTES = 900_000
/** Whole pictures side by side, one thread each: quicker than one picture on every thread. */
const WORKERS = Math.min(8, Math.max(2, os.availableParallelism() - 2))

export interface Size { width: number; height: number }

// libvips keeps recent files open, which stops Windows deleting them.
sharp.cache(false)
sharp.concurrency(1)

const RASTER = new Set([".jpg", ".jpeg", ".png", ".webp"])

async function resize(src: string, out: string): Promise<Size> {
  const ext = path.extname(src).toLowerCase()
  const bytes = fs.statSync(src).size
  // Decoding a 26-megapixel original is the slow part, so do it once: every
  // copy is made from these pixels, already upright and within SERVED_MAX.
  const { data, info } = await sharp(src).autoOrient()
    .resize({ width: SERVED_MAX, height: SERVED_MAX, fit: "inside", withoutEnlargement: true })
    .raw().toBuffer({ resolveWithObject: true })
  const pixels = () => sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
  const meta = await sharp(src).metadata()
  const original = meta.autoOrient
  // Where and on what it was taken (GPS, camera serial): never published, however small the file.
  const tagged = Boolean(meta.exif || meta.xmp || meta.iptc)
  let size: Size = original

  if (Math.max(original.width, original.height) > SERVED_MAX || bytes > HEAVY_BYTES || tagged) {
    const file = path.join(out, "served")
    const served = await (ext === ".png" ? pixels().png({ compressionLevel: 9 })
      : ext === ".webp" ? pixels().webp({ quality: 84 })
      : pixels().jpeg({ quality: 80, progressive: true })
    ).toFile(file)
    // Re-encoding something already well packed can make it bigger; keep the original then.
    if (served.size >= bytes && !tagged && info.width === original.width) fs.rmSync(file)
    else size = { width: info.width, height: info.height }
  }
  const widths = size.width > CARD_WIDTHS[1] ? [...CARD_WIDTHS, WIDE_WIDTH] : CARD_WIDTHS
  for (const w of widths) {
    await pixels()
      .resize({ width: w, withoutEnlargement: true })
      .webp(ext === ".png" ? { quality: 90, smartSubsample: true, effort: 2 } : { quality: 80, effort: 2 })
      .toFile(path.join(out, `${w}.webp`))
  }
  return { width: size.width, height: size.height }
}

/**
 * Write `mediaDir` to `destDir`, leaving out names in `held` (lowercase; the
 * images of unpublished daily notes). Returns the served size of every
 * photograph, keyed by its path under Media with forward slashes.
 */
export async function publishMedia(mediaDir: string, destDir: string, cacheDir: string, held: Set<string>) {
  const files = (fs.readdirSync(mediaDir, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => path.relative(mediaDir, path.join(e.parentPath, e.name)))
  const sizedDir = path.join(destDir, SIZED_DIR)
  fs.rmSync(sizedDir, { recursive: true, force: true })
  fs.mkdirSync(sizedDir, { recursive: true })
  fs.mkdirSync(cacheDir, { recursive: true })

  const sizes: Record<string, Size> = {}
  const used = new Set<string>()
  let made = 0
  const queue = [...files]

  const publish = async (rel: string) => {
    const src = path.join(mediaDir, rel)
    const dest = path.join(destDir, rel)
    if (held.has(path.basename(rel).toLowerCase())) return fs.rmSync(dest, { force: true }) // a copy from when it was public
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    if (!RASTER.has(path.extname(rel).toLowerCase())) return fs.copyFileSync(src, dest)

    const { size, mtimeMs } = fs.statSync(src)
    const key = createHash("sha1").update(`${VERSION}|${rel}|${size}|${mtimeMs}`).digest("hex")
    used.add(key)
    const cached = path.join(cacheDir, key)
    const done = path.join(cached, "size.json") // written last: without it the entry was interrupted
    if (!fs.existsSync(done)) {
      fs.rmSync(cached, { recursive: true, force: true })
      fs.mkdirSync(cached)
      fs.writeFileSync(done, JSON.stringify(await resize(src, cached)))
      made++
    }
    const name = rel.replace(/\\/g, "/")
    sizes[name] = JSON.parse(fs.readFileSync(done, "utf8")) as Size
    const served = path.join(cached, "served")
    fs.copyFileSync(fs.existsSync(served) ? served : src, dest)
    for (const file of fs.readdirSync(cached)) {
      if (!file.endsWith(".webp")) continue
      const target = path.join(sizedDir, `${rel}.${file}`)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(path.join(cached, file), target)
    }
  }

  await Promise.all(Array.from({ length: WORKERS }, async () => {
    for (let rel = queue.shift(); rel !== undefined; rel = queue.shift()) {
      try {
        await publish(rel)
      } catch (error) {
        throw new Error(`content/Media/${rel}: ${error instanceof Error ? error.message : error}`)
      }
    }
  }))
  for (const key of fs.readdirSync(cacheDir)) {
    if (!used.has(key)) fs.rmSync(path.join(cacheDir, key), { recursive: true, force: true })
  }
  return { sizes, count: files.length, made }
}
