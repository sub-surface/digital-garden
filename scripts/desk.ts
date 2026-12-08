/**
 * The desk from the laptop: content/desk.md, shown on the homepage under
 * "On the desk" (src/lib/desk-source.ts).
 *
 *   npm run desk                                  show it
 *   npm run desk -- reading "The Eye and the Index"
 *   npm run desk -- "looking at" "every neuron in a small model"
 *   npm run desk -- reading -                     clear a shelf
 *   npm run desk -- note "back from the coast"    the line above the shelves (- clears)
 *   npm run desk -- publish                       commit content/desk.md alone and push (a deploy)
 *
 * The prompt's `desk` command does the same from the site; both write the
 * file through the same parser, so either can follow the other.
 */
import * as fs from "fs"
import * as path from "path"
import { execFileSync } from "child_process"
import { fileURLToPath } from "url"
import { DESK_REPO_PATH, longDate, parseDesk, plainText, serializeDesk, setLead, setShelf, shelfIndex, type Desk } from "../src/lib/desk-source"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const file = path.join(root, DESK_REPO_PATH)
const pink = (s: string) => `\x1b[38;5;211m${s}\x1b[0m`
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`

function show(desk: Desk) {
  const when = desk.updated ? dim(` · updated ${longDate(desk.updated)}`) : ""
  console.log(`\n  ${pink("on the desk")}${when}`)
  if (desk.lead) console.log(`  ${dim(plainText(desk.lead))}`)
  const width = Math.max(8, ...desk.shelves.map((s) => s.label.length + 2))
  for (const s of desk.shelves) console.log(`  ${pink(s.label.toLowerCase().padEnd(width))}${plainText(s.text)}`)
  if (!desk.shelves.length) console.log(dim("  (bare)"))
  console.log("")
}

const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "inherit" })

const args = process.argv.slice(2)
if (!fs.existsSync(file)) {
  console.error(`${DESK_REPO_PATH} doesn't exist yet. Create it with a title in its frontmatter.`)
  process.exit(1)
}
const source = fs.readFileSync(file, "utf-8")
const desk = parseDesk(source)
const now = new Date()
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`

const [verb, ...rest] = args
if (!verb) {
  show(desk)
} else if (verb === "publish") {
  const changed = execFileSync("git", ["status", "--porcelain", "--", DESK_REPO_PATH], { cwd: root, encoding: "utf-8" }).trim()
  if (!changed) {
    console.log(dim("  the desk has no changes to publish."))
  } else {
    // Only the desk: whatever else is in progress stays out of this commit.
    git("commit", "-m", `desk: ${desk.updated ? `as of ${longDate(desk.updated)}` : "tidy the desk"}`, "--", DESK_REPO_PATH)
    git("push")
    console.log(pink("  published. the homepage catches up when the deploy lands."))
  }
} else {
  let next: Desk
  if (verb === "note") {
    const text = rest.join(" ").trim()
    next = setLead(desk, text === "-" ? "" : text, today)
  } else {
    // Shell quoting already groups a multi-word label: "looking at".
    const text = rest.join(" ").trim()
    if (!text) {
      const at = shelfIndex(desk, verb)
      console.log(at >= 0 ? `  ${desk.shelves[at].label.toLowerCase()}: ${plainText(desk.shelves[at].text)}` : dim(`  no '${verb}' shelf yet.`))
      process.exit(0)
    }
    if (text === "-" && shelfIndex(desk, verb) < 0) {
      console.error(`  no '${verb}' shelf to clear.`)
      process.exit(1)
    }
    next = setShelf(desk, verb, text === "-" ? null : text, today)
  }
  fs.writeFileSync(file, serializeDesk(next), "utf-8")
  show(next)
  console.log(dim("  saved. `npm run desk -- publish` commits it alone and pushes."))
}
