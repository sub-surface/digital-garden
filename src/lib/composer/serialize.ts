/**
 * Plate ↔ URL code. The full IR round-trips to a compact code packed into the
 * URL hash (`/apparatus#<code>`); opening the URL reconstructs the exact plate,
 * edits and all. Node anchors are stripped before encoding (they re-realize
 * deterministically on decode), which roughly halves the payload.
 *
 * Pure and dependency-free (its own base64url) so it round-trips in the headless
 * test and in the Worker as well as the browser.
 */

import { PEN_ROLES, type Plate } from "./types"
import { realizeNode } from "./realize"

const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

function bytesToB64(bytes: Uint8Array): string {
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0
    const n = (a << 16) | (b << 8) | c
    out += ALPHA[(n >> 18) & 63] + ALPHA[(n >> 12) & 63]
    out += i + 1 < bytes.length ? ALPHA[(n >> 6) & 63] : ""
    out += i + 2 < bytes.length ? ALPHA[n & 63] : ""
  }
  return out
}

function b64ToBytes(s: string): Uint8Array {
  const lookup = new Int16Array(128).fill(-1)
  for (let i = 0; i < ALPHA.length; i++) lookup[ALPHA.charCodeAt(i)] = i
  const out: number[] = []
  let buf = 0
  let bits = 0
  for (const ch of s) {
    const v = lookup[ch.charCodeAt(0)]
    if (v < 0) continue
    buf = (buf << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buf >> bits) & 0xff)
    }
  }
  return new Uint8Array(out)
}

/** Compact URL code for a plate (version-prefixed). */
export function encodePlate(plate: Plate): string {
  const slim: Plate = { ...plate, nodes: plate.nodes.map((n) => ({ ...n, anchors: [] })) }
  return "1" + bytesToB64(new TextEncoder().encode(JSON.stringify(slim)))
}

// ─── What a code may hold ────────────────────────────────────────────────────
// A code is whatever someone put in a link, and the plate it describes is drawn
// as SVG markup in the site's own origin. So it's checked field by field, and
// anything that isn't a plate this app could have made is refused whole.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)
const isStr = (v: unknown, max = 200): v is string => typeof v === "string" && v.length <= max
const isRole = (v: unknown) => (PEN_ROLES as unknown[]).includes(v)
const isBox = (v: unknown) => isObj(v) && [v.x, v.y, v.w, v.h].every(isNum)
const listOf = (v: unknown, max: number, ok: (item: Obj) => boolean) =>
  Array.isArray(v) && v.length <= max && v.every((item) => isObj(item) && ok(item))
const valuesAre = (v: unknown, ok: (value: unknown) => boolean) => isObj(v) && Object.values(v).every(ok)
const isPlain = (v: unknown) => isNum(v) || isStr(v, 2000) || typeof v === "boolean"

/** A hex, a colour word, or a colour function: the accent palette reads its
 * colours from the site's CSS, so they aren't always hex. Never url(). */
const COLOR = /^(?:#[0-9a-f]{3,8}|[a-z]{3,24}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix)\([a-z0-9\s.,%#/()+-]{1,100}\))$/i
export function isSafeColor(v: unknown): v is string {
  return isStr(v, 120) && COLOR.test(v) && !/url/i.test(v)
}

function isPlate(v: unknown): v is Plate {
  if (!isObj(v) || v.version !== 1) return false
  const { palette, ratio, post, meta } = v
  return (
    isStr(v.seed) && isNum(v.salt) && isStr(v.archetype) && isStr(v.era) &&
    Array.isArray(ratio) && ratio.length === 2 && ratio.every((n) => isNum(n) && n > 0 && n <= 1000) &&
    isObj(palette) && isStr(palette.id) && isStr(palette.name) &&
    (palette.source === "named" || palette.source === "accent") &&
    listOf(palette.pens, 16, (p) => isRole(p.role) && isSafeColor(p.color) && isStr(p.name)) &&
    listOf(v.nodes, 1000, (n) =>
      isStr(n.id) && isStr(n.motif) && isRole(n.penRole) && isBox(n.box) && isNum(n.seed) && isNum(n.z) &&
      (n.rotation === undefined || isNum(n.rotation)) && valuesAre(n.params, isPlain)) &&
    listOf(v.connectors, 2000, (c) =>
      isStr(c.id) && isStr(c.from) && isStr(c.to) && isStr(c.route) && isRole(c.penRole) &&
      (c.label === undefined || isStr(c.label, 2000)) && (c.params === undefined || valuesAre(c.params, isNum))) &&
    listOf(v.apparatus, 200, (a) =>
      isStr(a.id) && isStr(a.kind) && isRole(a.penRole) &&
      (a.box === undefined || isBox(a.box)) && (a.data === undefined || isObj(a.data))) &&
    isObj(post) && [post.inkBias, post.contrast, post.handJitter, post.lineWeight].every(isNum) &&
    isObj(meta) && isStr(meta.createdWith) && (meta.title === undefined || isStr(meta.title, 2000))
  )
}

/** Reconstruct a plate from its URL code, re-realizing anchors. Returns null on any error. */
export function decodePlate(code: string): Plate | null {
  try {
    if (code[0] !== "1") return null
    const json = new TextDecoder().decode(b64ToBytes(code.slice(1)))
    const plate: unknown = JSON.parse(json)
    if (!isPlate(plate)) return null
    plate.nodes = plate.nodes.map((n) => ({ ...n, anchors: realizeNode(n, plate.seed).anchors }))
    return plate
  } catch {
    return null
  }
}
