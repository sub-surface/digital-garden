/**
 * Seedlings: a half-formed thought dropped into the vault from the prompt
 * (`desk capture <title> [:: text]`), to be grown later in Obsidian.
 *
 * Each is a new file in content/Seedlings/, `growth: larval` and
 * `private: true`, so it reaches the vault (and the owner's phone) without
 * being published: tending it means deleting the `private` line. Pure; the
 * prompt previews with it and the Worker (src/worker/desk.ts) writes with it.
 */

export const SEEDLING_DIR = "content/Seedlings"
export const SEEDLING_MAX_TEXT = 4_000

/** A title as a filename Obsidian and every OS accept: no path or link characters. */
export function seedlingFileName(title: string): string {
  const name = title
    .replace(/[\\/:*?"<>|#^[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 80)
    .trim()
  return name ? `${name}.md` : ""
}

/** Text made inert for MDX (notes compile as MDX: a raw `{` or `<` would be code). */
function inert(text: string): string {
  return text.replace(/[\\{}<>]/g, (c) => `\\${c}`)
}

/** The new note's source. */
export function seedlingSource(title: string, text: string, today: string): string {
  const clean = title.replace(/[\r\n]+/g, " ").trim()
  const body = text.replace(/\r\n/g, "\n").trim()
  return [
    "---",
    `title: ${JSON.stringify(clean)}`,
    `date: ${today}`,
    "growth: larval",
    "private: true",
    "tags:",
    "  - seedling",
    "---",
    "",
    body ? `${inert(body)}\n` : "",
  ].join("\n")
}

/** `<title> :: <text>` (or just a title) from the prompt's words. */
export function splitCapture(line: string): { title: string; text: string } {
  const at = line.indexOf("::")
  const strip = (s: string) => s.trim().replace(/^"(.*)"$/s, "$1").trim()
  return at < 0 ? { title: strip(line), text: "" } : { title: strip(line.slice(0, at)), text: strip(line.slice(at + 2)) }
}
