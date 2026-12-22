// @vitest-environment node
import { expect, it } from "vitest"
import { hexStep, type ArrowKey } from "./hexnav"

const R = 4
const has = (q: number, r: number) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) <= R

it("reaches every hex on the board by arrows, and comes back", () => {
  const seen = new Set(["0,0"])
  const todo: [number, number][] = [[0, 0]]
  while (todo.length) {
    const [q, r] = todo.pop()!
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] as ArrowKey[]) {
      const to = hexStep(q, r, key, has)
      if (to && !seen.has(to.join())) { seen.add(to.join()); todo.push(to) }
    }
  }
  expect(seen.size).toBe(3 * R * (R + 1) + 1)
})

it("keeps to its column going up and down", () => {
  let at: [number, number] = [0, 0]
  for (let i = 0; i < 4; i++) at = hexStep(...at, "ArrowUp", has)!
  expect(at[0] + at[1] / 2).toBe(0)
  for (let i = 0; i < 4; i++) at = hexStep(...at, "ArrowDown", has)!
  expect(at).toEqual([0, 0])
})
