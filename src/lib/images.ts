/**
 * Photographs, at the size they're shown.
 *
 * content/Media holds the originals (up to 22 MB each). The build
 * (scripts/images.ts) publishes each one capped at SERVED_MAX on its long edge
 * under its own name, plus WebP copies at the widths below, so any
 * /content/Media path works as it always did and an <img> can offer the
 * browser something smaller. Shared by the build and the browser: pure.
 */

/** Long edge of the picture served at the plain /content/Media/… address. */
export const SERVED_MAX = 2560
/** Every photograph has these two (never enlarged, so a small one repeats itself). */
export const CARD_WIDTHS = [640, 1280] as const
/** …and this one if it is wider than 1280. */
export const WIDE_WIDTH = 1920

export const SIZED_DIR = "_sized"
const MEDIA = "/content/Media/"
const RASTER = /\.(jpe?g|png|webp)$/i

export function isSizedImage(src: string): boolean {
  return src.startsWith(MEDIA) && RASTER.test(src)
}

/** `/content/Media/a b.jpg` → `/content/Media/_sized/a%20b.jpg.640.webp` (srcset splits on spaces and commas). */
export function sizedUrl(src: string, width: number): string {
  let file = src.slice(MEDIA.length)
  try { file = decodeURI(file) } catch { /* a stray % in the name: take it as written */ }
  return `${MEDIA}${SIZED_DIR}/${encodeURI(`${file}.${width}.webp`).replace(/,/g, "%2C")}`
}

/**
 * Attributes for an <img>: `<img {...sizedImage(src, "300px")} />`. `sizes` is
 * how wide the picture is drawn. `width` is its real width where known, which
 * adds the widest copy. Anything that isn't one of ours comes back as it was.
 */
export function sizedImage(src: string, sizes: string, width = 0): { src: string; srcSet?: string; sizes?: string } {
  if (!isSizedImage(src)) return { src }
  const widths: number[] = [...CARD_WIDTHS]
  if (width > CARD_WIDTHS[1]) widths.push(WIDE_WIDTH)
  return {
    src,
    srcSet: widths.map((w) => `${sizedUrl(src, w)} ${width ? Math.min(w, width) : w}w`).join(", "),
    sizes,
  }
}
