// @vitest-environment node
import { expect, it } from "vitest"
import { banTarget, parseBan } from "./banCommand"

it("reads /ban, for a day unless told otherwise", () => {
  expect(parseBan(["@abbas"])).toEqual({ username: "abbas", type: "temporary", duration_hours: 24 })
  expect(parseBan(["abbas", "7d", "being", "rude"])).toEqual({ username: "abbas", type: "temporary", duration_hours: 168, reason: "being rude" })
  expect(parseBan(["abbas", "permanent"])).toEqual({ username: "abbas", type: "permanent" })
  // A reason isn't a duration.
  expect(parseBan(["abbas", "permanently", "rude"])).toMatchObject({ type: "temporary", reason: "permanently rude" })
  expect(parseBan([])).toHaveProperty("error")
  expect(parseBan(["abbas", "99w"])).toHaveProperty("error")
  expect(banTarget("00000000-0000-4000-8000-000000000001")).toHaveProperty("user_id")
})
