/**
 * The desk's parser (src/lib/desk-source.ts): a round trip is byte for byte,
 * shelves edit in place, and `<Desk />` expands in the one note pipeline.
 * Also the desk's company: found haiku, the drawer and seedlings.
 */
import assert from "node:assert/strict"
import * as fs from "fs"
import "../src/lib/pipeline-host-node"
import { renderNoteHtml } from "../src/lib/note-pipeline"
import { deskBlock, expandDesk, parseDesk, plainText, serializeDesk, setLead, setShelf } from "../src/lib/desk-source"
import { foundHaiku, runsOf, syllables } from "../src/lib/found-haiku"
import { drawerNotes, drawerPick, drawerWhen, noteDay } from "../src/lib/drawer"
import { seedlingFileName, seedlingSource, splitCapture } from "../src/lib/seedling"

// Two trailing spaces end each shelf but the last (a markdown hard break).
const BR = "  "
const sample = `---
title: On the desk
updated: 2026-11-11
tags:
  - meta
---

Back from the coast.

**Making** · p(doom), rebuilt ([[10-11-26|more]]).${BR}
**Looking at** · every neuron at [neurons](https://neurons.subsurfaces.net).${BR}
**Reading** · *The Eye and the Index*.
`

const desk = parseDesk(sample)
assert.equal(desk.updated, "2026-11-11")
assert.equal(desk.lead, "Back from the coast.")
assert.deepEqual(desk.shelves.map((s) => s.label), ["Making", "Looking at", "Reading"])
assert.equal(serializeDesk(desk), sample, "an untouched desk round-trips byte for byte")

// Editing: a shelf in place (case-insensitive), a new one at the end, a clear, the date.
let next = setShelf(desk, "reading", "*Difference and Repetition*", "2026-12-08")
next = setShelf(next, "listening", "the turntable", "2026-12-08")
next = setShelf(next, "LOOKING AT", null, "2026-12-08")
next = setLead(next, "", "2026-12-08")
const out = serializeDesk(next)
assert.match(out, /^updated: 2026-12-08$/m)
assert.match(out, /\*\*Reading\*\* · \*Difference and Repetition\*  \n\*\*Listening\*\* · the turntable\n$/)
assert.doesNotMatch(out, /Looking at|Back from/)
assert.deepEqual(parseDesk(out).shelves.map((s) => s.label), ["Making", "Reading", "Listening"])

// A desk without `updated` gains it inside the frontmatter.
assert.match(serializeDesk(setShelf(parseDesk("---\ntitle: x\n---\n"), "making", "y", "2026-01-02")), /^---\ntitle: x\nupdated: 2026-01-02\n---\n\n\*\*Making\*\* · y\n$/)

// The homepage block, and the expansion.
assert.match(deskBlock(desk), /^\*Updated 11 November 2026\*\n\nBack from the coast\.\n\n\*\*Making\*\*/)
assert.equal(expandDesk("no desk here", () => sample), "no desk here")
assert.equal(expandDesk("a\n<Desk />\nb", () => null), "a\n<Desk />\nb", "an unreadable desk leaves the line, which the island step reports")
assert.match(expandDesk("a\n\n<Desk />\n\nb", () => sample), /^a\n\n\*Updated 11 November 2026\*[\s\S]*\*The Eye and the Index\*\.\n\n<Drawer \/>\n\nb$/)
assert.equal(plainText("p(doom), rebuilt ([[10-11-26|more]]) at [neurons](https://x) *now*"), "p(doom), rebuilt (more) at neurons now")

// Through the real pipeline: links resolve and nothing is reported. Only when
// the vault has a desk (content/desk.md); otherwise the line is an error.
const { html, errors } = await renderNoteHtml("<Desk />\n")
if (fs.existsSync("content/desk.md")) {
  assert.deepEqual(errors, [], "the desk renders cleanly through the pipeline")
  assert.match(html, /Updated /)
} else {
  assert.ok(errors.length > 0, "without content/desk.md, <Desk /> is a visible error")
}

// Found haiku: syllables by heuristic, runs that don't hang, the same poem for the same seed.
for (const [w, n] of [["desk", 1], ["table", 2], ["listening", 3], ["machine", 2], ["coast", 1], ["vending", 2], ["golden", 2], ["the", 1], ["p(doom)", 1], ["42", 0]] as const) {
  assert.equal(syllables(w), n, `syllables(${w})`)
}
assert.deepEqual(runsOf("the eye and the index", 5), ["eye and the index"])
assert.ok(runsOf("a vending machine called the", 5).every((l) => !/ (the|called)$/.test(l)), "no line ends hanging")
assert.deepEqual(runsOf("one two. red green blue grey", 3), ["red green blue", "green blue grey"], "a line doesn't run through a full stop")
assert.ok(runsOf("every neuron in a small language model", 5).includes("in a small language"))
assert.ok(!runsOf("every neuron in a small language model", 5, true).includes("in a small language"), "strict lines don't stop mid-phrase")
const shelvesText = desk.shelves.map((x) => plainText(x.text))
const poem = foundHaiku([...shelvesText, "every neuron in a small language model, at the edge of what we know", "whatever is on the turntable tonight and my own homemade instruments"], 7)
assert.ok(poem, "the desk holds a haiku")
assert.deepEqual(poem!.map((l) => l.split(" ").reduce((n, w) => n + syllables(w), 0)), [5, 7, 5])
assert.deepEqual(foundHaiku([...shelvesText, "every neuron in a small language model, at the edge of what we know", "whatever is on the turntable tonight and my own homemade instruments"], 7), poem, "same seed, same poem")
assert.equal(foundHaiku(["two words"], 1), null)

// The drawer: old or undated notes, never system/wiki/meta, the same pick all day.
const notes = [
  { slug: "getting-lost", title: "getting lost" },
  { slug: "Writing/Old", title: "Old", date: "Tue Feb 25 2025 00:00:00 GMT+0000 (Greenwich Mean Time)" },
  { slug: "fresh", title: "Fresh", date: "2026-12-01" },
  { slug: "wiki/Stub", title: "Stub" },
  { slug: "Housekeeping", title: "Housekeeping", tags: ["meta"] },
  { slug: "chess", title: "Chess", system: true },
  { slug: "secret", title: "S", private: true },
]
assert.deepEqual(drawerNotes(notes, "2026-12-08").map((n) => n.slug), ["getting-lost", "Writing/Old"])
assert.equal(noteDay("Tue Feb 25 2025 00:00:00 GMT+0000 (Greenwich Mean Time)"), "2025-02-25")
assert.equal(drawerWhen(notes[1]), "February 2025")
assert.equal(drawerWhen(notes[0]), "undated")
assert.equal(drawerPick(notes, "2026-12-08")?.slug, drawerPick(notes, "2026-12-08")?.slug)
assert.equal(drawerPick([], "2026-12-08"), null)

// Seedlings: a safe file name, private larval frontmatter, inert MDX body.
assert.equal(seedlingFileName('a/b: "c" [[d]]?'), "a b c d.md")
assert.equal(seedlingFileName("///"), "")
assert.deepEqual(splitCapture('"On drawers" :: things kept, not used'), { title: "On drawers", text: "things kept, not used" })
assert.deepEqual(splitCapture("just a title"), { title: "just a title", text: "" })
const seed = seedlingSource('He said "hi"\nthere', "x {y} <z>", "2026-12-08")
assert.ok(seed.startsWith('---\ntitle: "He said \\"hi\\" there"\ndate: 2026-12-08\ngrowth: larval\nprivate: true\n'), seed)
assert.ok(seed.endsWith(String.raw`x \{y\} \<z\>` + "\n"), seed)

console.log("Desk: parser round-trips, edits in place and expands through the pipeline.")
