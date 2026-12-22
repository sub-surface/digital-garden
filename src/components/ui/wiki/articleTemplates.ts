/**
 * What a new wiki article starts as, by type, and how one already being written
 * follows a change of title or type. Pure.
 */

export type ArticleType = "philosopher" | "concept" | "movement" | "misc" | "custom"

export const TYPE_CONFIG: Record<ArticleType, {
  label: string
  description: string
  folder: string
  frontmatter: (title: string) => string
  bodyTemplate: string
}> = {
  philosopher: {
    label: "Philosopher",
    description: "A philosopher profile with biography and positions",
    folder: "content/Wiki/Philosophers",
    frontmatter: (title) => [
      "---",
      `title: ${JSON.stringify(title)}`,
      `description: ""`,
      "tags: [wiki, philosopher]",
      "type: philosopher",
      'born: ""',
      'died: ""',
      'school: ""',
      'main_interests: ""',
      'notable_ideas: ""',
      "---",
    ].join("\n"),
    bodyTemplate: `\n# Philosopher: $TITLE\n\n> "Notable quote here."\n\n## Quick Info\n* **Dates:** \n* **Nationality:** \n* **Philosophical Tradition:** \n* **Areas of Specialization (AOS):** \n* **Notable For:** \n\n---\n\n## Biography Summary\n\n\n## Key Philosophical Contributions\n\n### Main Contribution\n\n\n## PhilPapers Survey Profile\n*Based on their writings, where would this philosopher stand on the major questions?*\n\n* **Mind:** \n* **Free Will:** \n* **Knowledge:** \n* **Meta-ethics:** \n* **God:** \n\n---\n\n## Major Works\n1. *Work Title* (Year) - Description.\n\n## Influence & Legacy\n* **Influenced by:** \n* **Followers/School:** \n* **Notable Critics:** \n* **Impact on Philosophy:** \n`,
  },
  concept: {
    label: "Concept",
    description: "A philosophical concept, distinction, or idea",
    folder: "content/Wiki/Concepts",
    frontmatter: (title) => [
      "---",
      `title: ${JSON.stringify(title)}`,
      `description: ""`,
      "tags: [wiki, concept]",
      "type: concept",
      "---",
    ].join("\n"),
    bodyTemplate: `\n# $TITLE\n\n## Overview\n\n\n## Key Distinctions\n\n\n## Historical Development\n\n\n## Major Positions\n\n\n## Further Reading\n\n`,
  },
  movement: {
    label: "Movement",
    description: "A philosophical tradition, school, or intellectual lineage",
    folder: "content/Wiki/Movements",
    frontmatter: (title) => [
      "---",
      `title: ${JSON.stringify(title)}`,
      `description: ""`,
      "tags: [wiki, movement]",
      "type: movement",
      "---",
    ].join("\n"),
    bodyTemplate: `\n# $TITLE\n\n## Overview\n\n\n## Key Figures\n\n\n## Core Tenets\n\n\n## Historical Context\n\n\n## Influence & Legacy\n\n\n## Further Reading\n\n`,
  },
  misc: {
    label: "Misc / General",
    description: "A wiki page in the root Wiki folder",
    folder: "content/Wiki",
    frontmatter: (title) => [
      "---",
      `title: ${JSON.stringify(title)}`,
      `description: ""`,
      "tags: [wiki]",
      "---",
    ].join("\n"),
    bodyTemplate: `\n# $TITLE\n\n`,
  },
  custom: {
    label: "Custom (Blank)",
    description: "A blank starter page for advanced users",
    folder: "content/Wiki",
    frontmatter: (title) => [
      "---",
      `title: ${JSON.stringify(title)}`,
      `description: ""`,
      "tags: [wiki]",
      "---",
    ].join("\n"),
    bodyTemplate: `\n# $TITLE\n\n`,
  },
}

export function articleTemplate(type: ArticleType, title: string): string {
  const { frontmatter, bodyTemplate } = TYPE_CONFIG[type]
  return frontmatter(title) + bodyTemplate.replace(/\$TITLE/g, () => title)
}

/**
 * Carry an article over to another title or type without touching what has been
 * written: only lines still exactly as the old template left them change (the
 * title, the heading, and the frontmatter's tags and type).
 */
export function retarget(content: string, from: { type: ArticleType; title: string }, to: { type: ArticleType; title: string }): string {
  const lines = content.split("\n")
  const swap = (old: string | undefined, next: string | undefined) => {
    if (!old || old === next) return
    const at = lines.indexOf(old)
    if (at >= 0) lines.splice(at, 1, ...(next ? [next] : []))
  }
  const was = articleTemplate(from.type, from.title).split("\n")
  const now = articleTemplate(to.type, to.title).split("\n")
  const line = (all: string[], start: string) => all.find((l) => l.startsWith(start))
  for (const start of ["title: ", "tags: ", "type: ", "# "]) swap(line(was, start), line(now, start))
  // From a type that has no `type:` line to one that does.
  const type = line(now, "type: "), tags = line(now, "tags: ")
  if (type && !line(was, "type: ") && tags && !lines.includes(type)) {
    const at = lines.indexOf(tags)
    if (at >= 0) lines.splice(at + 1, 0, type)
  }
  return lines.join("\n")
}
