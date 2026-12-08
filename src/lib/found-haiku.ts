/**
 * Found haiku: three runs of words lifted, in order, from text that already
 * exists (the desk's shelves), cut where they come to 5, 7 and 5 syllables.
 * Nothing is written; the poem is only noticed. The same seed gives the same
 * poem, so `desk haiku` is the day's haiku until asked `again`.
 *
 * Pure and dependency-free (prompt, tests and anything else can share it).
 */

/** Words a line shouldn't end on: it would hang, waiting for the next word. */
const HANGING = new Set([
  "a", "an", "the", "of", "to", "and", "or", "but", "with", "at", "in", "on", "for", "by", "from",
  "who", "that", "which", "my", "your", "his", "her", "its", "our", "their", "is", "are", "was",
  "be", "as", "into", "called", "made", "whose", "than", "if", "so", "one", "am", "says", "were",
  "where", "never", "very", "every", "own", "small", "six", "ten", "two", "three", "four", "five",
])

/** Words a line shouldn't start on: it would be the tail of the line before. */
const LEANING = new Set(["of", "are", "is", "was", "were", "am", "whose", "says", "to", "than"])

/**
 * Syllables in an English word, by the usual vowel-group heuristic (silent e,
 * -es/-ed, a leading y). Close enough for poems found by a machine; 0 for
 * tokens with no letters.
 */
export function syllables(word: string): number {
  let w = word.toLowerCase().replace(/[^a-z]/g, "")
  if (!w) return 0
  if (w.length <= 3) return 1
  w = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, (m) => m[0]).replace(/^y/, "")
  const groups = w.match(/[aeiouy]{1,2}/g)
  return Math.max(1, groups ? groups.length : 1)
}

interface Token { word: string; count: number; stop: boolean; pause: boolean }

/** A word we can count: letters (an apostrophe or hyphen inside), no digits, no dotted domains. */
function tokenise(text: string): (Token | null)[] {
  return text.split(/\s+/).filter(Boolean).map((raw) => {
    const word = raw.replace(/^[^\p{L}]+|[^\p{L}?!]+$/gu, "")
    // Uncountable: digits, domains, anything bracketed (link asides such as
    // "(more)"), acronyms ("AI" is two syllables, "VW" four).
    if (!word || /\d/.test(raw) || /\p{L}\.\p{L}/u.test(raw) || /[()[\]{}/\@]/.test(raw) || /^\p{Lu}{2,}$/u.test(word)) return null
    return { word, count: syllables(word), stop: /[.;:!?]["')\]]*$/.test(raw), pause: /[,;:.!?]["')\]]*$/.test(raw) }
  })
}

const lower = (t: Token) => t.word.toLowerCase().replace(/[?!]+$/, "")

/**
 * Every in-order run of words in `text` coming to exactly `n` syllables that
 * neither hangs nor leans. `strict` also asks the run to sit on phrase
 * boundaries: it starts after a pause or on a phrase's first word (the, and,
 * with...), and ends at a pause or just before such a word, so "in a small
 * language" (model follows) is not a line but "a factory game where" ... is.
 */
export function runsOf(text: string, n: number, strict = false): string[] {
  const tokens = tokenise(text)
  const opens = (t: Token | null | undefined) => !t || HANGING.has(lower(t))
  const out: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const first = tokens[i]
    if (!first || LEANING.has(lower(first))) continue
    const prev = tokens[i - 1]
    if (strict && prev && !prev.pause && !HANGING.has(lower(first))) continue
    let sum = 0
    for (let j = i; j < tokens.length; j++) {
      const t = tokens[j]
      if (!t) break
      sum += t.count
      if (sum > n) break
      if (sum === n) {
        if (!HANGING.has(lower(t)) && (!strict || t.pause || opens(tokens[j + 1]))) {
          out.push(tokens.slice(i, j + 1).map((x) => x!.word).join(" ").toLowerCase())
        }
        break
      }
      if (t.stop) break // a line may end at a sentence's end, not run through it
    }
  }
  return [...new Set(out)]
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A 5-7-5 haiku found in `sources` (each a passage, e.g. one shelf), or null
 * when they don't hold one. The three lines come from different passages when
 * the sources allow it.
 */
export function foundHaiku(sources: readonly string[], seed: number): [string, string, string] | null {
  const rand = mulberry32(seed)
  const pick = <T,>(xs: readonly T[]): T | undefined => xs[Math.floor(rand() * xs.length)]
  // Lines that sit on phrase boundaries if the sources have enough of them,
  // else any line that doesn't hang.
  const lines = (n: number, strict: boolean) => sources.flatMap((s, i) => runsOf(s, n, strict).map((line) => ({ line, i })))
  let fives = lines(5, true)
  let sevens = lines(7, true)
  if (fives.length < 2 || !sevens.length) [fives, sevens] = [lines(5, false), lines(7, false)]
  if (fives.length < 2 || !sevens.length) return null
  const middle = pick(sevens)!
  const others = (avoid: number[]) => {
    const apart = fives.filter((f) => !avoid.includes(f.i))
    return apart.length ? apart : fives
  }
  const first = pick(others([middle.i]))!
  const last = pick(others([middle.i, first.i]).filter((f) => f.line !== first.line)) ?? pick(fives.filter((f) => f.line !== first.line))
  if (!last) return null
  return [first.line, middle.line, last.line]
}
