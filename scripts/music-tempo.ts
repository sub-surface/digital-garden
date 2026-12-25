/**
 * music-tempo.ts: the tempo of each track, for the record's Score face (one
 * turn is four bars, so the drums line up as spokes).
 *
 *   npm run music:tempo                 measure tracks that have no `bpm` yet
 *   npm run music:tempo -- "Not Yet"    show what it hears in one track, writing nothing
 *
 * A `bpm` already in public/music.json is never touched: if one is wrong, type
 * the right figure there. `null` means it listened and found no steady tempo.
 */
import * as fs from "fs"
import * as path from "path"
import { fileURLToPath, pathToFileURL } from "url"
import { execFileSync } from "child_process"
import { readTempo } from "../src/lib/grooves"
import type { Track } from "../src/types/content"

const MANIFEST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "public", "music.json")
const RATE = 22050

/** `source`: a file or an address, anything ffmpeg reads. */
export async function tempoOf(source: string, ffmpeg = "ffmpeg"): Promise<number | null> {
  const raw = execFileSync(ffmpeg, ["-v", "error", "-i", source, "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"], { maxBuffer: 1024 ** 3 })
  const samples = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + (raw.length & ~3)))
  return (await readTempo(samples, RATE)).bpm
}

async function main() {
  const tracks = JSON.parse(fs.readFileSync(MANIFEST, "utf-8")) as Track[]
  const asked = process.argv.slice(2).join(" ").toLowerCase()
  const todo = tracks.filter((t) => (asked ? t.title.toLowerCase() === asked : t.bpm === undefined))
  if (!todo.length) return console.log(asked ? `No track called “${asked}”.` : "✓ Every track has been measured.")
  for (const t of todo) {
    const bpm = await tempoOf(t.audio)
    if (!asked) t.bpm = bpm
    console.log(`${t.title}: ${bpm ?? "no steady tempo"}${asked && t.bpm !== undefined ? ` (music.json says ${t.bpm})` : ""}`)
  }
  if (!asked) fs.writeFileSync(MANIFEST, JSON.stringify(tracks, null, 2))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => { console.error(err); process.exit(1) })
}
