/**
 * The desk's parser (src/lib/desk-source.ts): a round trip is byte for byte,
 * shelves edit in place, and `<Desk />` expands in the one note pipeline.
 */
import assert from "node:assert/strict"
import * as fs from "fs"
import "../src/lib/pipeline-host-node"
import { renderNoteHtml } from "../src/lib/note-pipeline"
import { deskBlock, expandDesk, parseDesk, plainText, serializeDesk, setLead, setShelf } from "../src/lib/desk-source"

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
assert.match(expandDesk("a\n\n<Desk />\n\nb", () => sample), /^a\n\n\*Updated 11 November 2026\*[\s\S]*\*The Eye and the Index\*\.\n\nb$/)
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

console.log("Desk: parser round-trips, edits in place and expands through the pipeline.")
