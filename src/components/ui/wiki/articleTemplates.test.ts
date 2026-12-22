// @vitest-environment node
import { expect, it } from "vitest"
import { TYPE_CONFIG, articleTemplate, retarget, type ArticleType } from "./articleTemplates"

it("carries an article to a new title without touching what was written", () => {
  const from = { type: "philosopher", title: "Humee" } as const
  const text = articleTemplate(from.type, from.title) + "\nHumee was wrong about # Humee.\n"
  const next = retarget(text, from, { type: "philosopher", title: 'Hume "the" $& Good' })
  expect(next).toContain('title: "Hume \\"the\\" $& Good"')
  expect(next).toContain("\nHumee was wrong about # Humee.\n")
  expect(next).not.toContain('title: "Humee"')
})

it("leaves a blank article as if it had been started with the new title", () => {
  for (const type of Object.keys(TYPE_CONFIG) as ArticleType[]) {
    expect(retarget(articleTemplate(type, "X"), { type, title: "X" }, { type, title: "Y" })).toBe(articleTemplate(type, "Y"))
  }
})
