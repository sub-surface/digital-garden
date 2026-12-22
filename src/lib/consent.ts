/**
 * The reader's answer to the cookie banner, for every subdomain at once.
 *
 * The only thing it governs is where a sign-in is kept: in a cookie the
 * subdomains share, or (rejected) in this one's localStorage. The answer itself
 * is a cookie on the shared domain, since localStorage can't be seen from
 * another subdomain; it says nothing about who the reader is.
 */
const DOMAIN = import.meta.env.VITE_COOKIE_DOMAIN as string | undefined
const KEY = "cookie-consent"
const YEAR = 60 * 60 * 24 * 365

export type Consent = "accepted" | "rejected"

export function getCookie(name: string): string | null {
  const row = document.cookie.split("; ").find((r) => r.startsWith(`${name}=`))
  return row ? decodeURIComponent(row.slice(name.length + 1)) : null
}

/** Set a cookie on `domain`, or with no value expire it. */
export function putCookie(name: string, value: string | null, domain: string) {
  document.cookie = [
    `${name}=${value === null ? "" : encodeURIComponent(value)}`,
    `domain=${domain}`,
    "path=/",
    `max-age=${value === null ? 0 : YEAR}`,
    "SameSite=Lax",
    "Secure",
  ].join("; ")
}

/** Is this the name of a stored Supabase sign-in (or its helpers)? */
export const isAuthKey = (key: string) => key.startsWith("sb-") && key.includes("auth-token")

const asConsent = (v: string | null): Consent | null => (v === "accepted" || v === "rejected" ? v : null)

export function readConsent(): Consent | null {
  if (typeof document === "undefined") return null
  let local: Consent | null = null
  try { local = asConsent(localStorage.getItem(KEY)) } catch { /* storage blocked */ }
  return asConsent(getCookie(KEY)) ?? local
}

/**
 * Record the answer. Rejecting moves a sign-in out of the shared cookie into
 * this origin's storage, so the reader stays signed in here and nowhere else.
 */
export function writeConsent(choice: Consent, domain = DOMAIN) {
  try { localStorage.setItem(KEY, choice) } catch { /* the cookie below still says it */ }
  if (!domain) return
  putCookie(KEY, choice, domain)
  if (choice !== "rejected") return
  for (const row of document.cookie.split("; ")) {
    const name = row.split("=")[0]
    if (!isAuthKey(name)) continue
    const value = getCookie(name)
    try { if (value) localStorage.setItem(name, value) } catch { /* signed out, then */ }
    putCookie(name, null, domain)
  }
}
