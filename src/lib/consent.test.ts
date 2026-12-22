import { beforeEach, expect, it, vi } from "vitest"
import { getCookie, isAuthKey, readConsent, writeConsent } from "./consent"

// jsdom's page isn't https on a shared domain, so stand in for the cookie jar.
let jar: Map<string, string>
beforeEach(() => {
  localStorage.clear()
  jar = new Map()
  vi.spyOn(document, "cookie", "get").mockImplementation(() => [...jar].map(([k, v]) => `${k}=${v}`).join("; "))
  vi.spyOn(document, "cookie", "set").mockImplementation((row) => {
    const [name, value] = row.split("; ")[0].split("=")
    if (row.includes("max-age=0")) jar.delete(name)
    else jar.set(name, value)
  })
})

it("takes a sign-in out of the shared cookie when cookies are rejected", () => {
  jar.set("sb-x-auth-token", encodeURIComponent('{"a":1}'))
  jar.set("other", "1")
  writeConsent("rejected", ".example.test")
  expect(getCookie("sb-x-auth-token")).toBeNull()
  expect(localStorage.getItem("sb-x-auth-token")).toBe('{"a":1}')
  expect(getCookie("other")).toBe("1")
  expect(readConsent()).toBe("rejected")
})

it("is one answer for every subdomain", () => {
  localStorage.setItem("cookie-consent", "accepted")
  jar.set("cookie-consent", "rejected") // given on another subdomain, later
  expect(readConsent()).toBe("rejected")
  expect(isAuthKey("sb-x-auth-token-code-verifier")).toBe(true)
  expect(isAuthKey("garden-settings")).toBe(false)
})
