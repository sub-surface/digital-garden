import { Env, AuthUser, BanProfile, ProfileData } from "./types"

// ─── CORS ────────────────────────────────────────────────────────────────────
// Auth is Bearer-header based (no cookies), so CORS is about not handing API
// responses to arbitrary origins — reflect only our own hosts + local dev.
export const ALLOWED_ORIGINS = new Set([
  "https://subsurfaces.net",
  "https://www.subsurfaces.net",
  "https://wiki.subsurfaces.net",
  "https://chat.subsurfaces.net",
  "https://os.subsurfaces.net",
  "https://music.subsurfaces.net",
  "http://localhost:5173",
  "http://localhost:8787",
])

export function corsHeaders(origin?: string | null): Record<string, string> {
  const allowed = origin && ALLOWED_ORIGINS.has(origin) ? origin : "https://subsurfaces.net"
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Vary": "Origin",
  }
}

/** Applied by the dispatcher to every /api response (handlers don't set CORS). */
export function applyApiHeaders(response: Response, origin: string | null): Response {
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(corsHeaders(origin))) headers.set(k, v)
  headers.set("X-Content-Type-Options", "nosniff")
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store")
  return new Response(response.body, { status: response.status, headers })
}

export function jsonResponse(data: unknown, status = 200) {
  return Response.json(data, { status })
}

/** Log an upstream (Supabase/GitHub/…) failure with enough detail to debug it,
 * then return a client-safe error. Failure must be visible — design law. */
export async function upstreamError(label: string, res: Response, clientMessage: string, status = 500) {
  let detail = ""
  try { detail = (await res.text()).slice(0, 300) } catch { /* body already consumed / unreadable */ }
  console.error(`[upstream] ${label}: ${res.status} ${detail}`)
  return jsonResponse({ error: clientMessage }, status)
}

/** Parse a JSON request body. Returns a 400 Response on malformed input so
 * handlers can write `const body = await readJson<T>(request); if (body instanceof Response) return body`.
 * Only checks that the body is a JSON object — field validation stays with the handler. */
export async function readJson<T extends object>(request: Request): Promise<Partial<T> | Response> {
  try {
    const body = await request.json()
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Partial<T>
  } catch { /* fall through */ }
  return jsonResponse({ error: "Invalid request body" }, 400)
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
/** IDs interpolated into PostgREST filters must be validated: an unencoded
 * `x&id=neq.0` would otherwise widen a PATCH to every row. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value)
}

/** Cloudflare Turnstile siteverify. Fails closed (missing secret, network error, bad JSON). */
export async function verifyTurnstile(env: Env, token: unknown, request: Request): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY || typeof token !== "string" || !token) return false
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: env.TURNSTILE_SECRET_KEY,
        response: token,
        remoteip: request.headers.get("CF-Connecting-IP") ?? undefined,
      }),
    })
    const data = await res.json<{ success?: boolean }>()
    return data.success === true
  } catch (e) {
    console.error("[upstream] turnstile verify failed:", e)
    return false
  }
}

// ─── External API helpers ────────────────────────────────────────────────────
/** The content repository wiki submissions/edits open PRs against. */
export const CONTENT_REPO = "/repos/sub-surface/digital-garden"

/** Bytes → base64, chunked so a large image doesn't overflow the call stack. */
export function bytesBase64(bytes: Uint8Array): string {
  let bin = ""
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** GitHub's base64 file content (line-wrapped) → UTF-8 text. */
export function base64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ""))
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

export function ghApi(env: Env) {
  return (path: string, method: string, payload?: unknown) =>
    fetch(`https://api.github.com${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "digital-garden-wiki-edit/1.0",
      },
      body: payload ? JSON.stringify(payload) : undefined,
    })
}

/** The site database (D1). Required: wrangler.toml binds it in every deploy. */
export function siteDb(env: Env): D1Database {
  if (!env.DB) throw new Error("D1 binding DB is not configured (wrangler.toml)")
  return env.DB
}

export const nowIso = () => new Date().toISOString()

export function supabaseRest(env: Env, path: string, method = "GET", body?: unknown, prefer?: string) {
  return fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: prefer ?? (method === "POST" ? "return=representation" : "return=minimal"),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
}

/** Keys are stored only as this. */
export async function hashApiKey(key: string): Promise<string> {
  const data = new TextEncoder().encode(key)
  const hashBuffer = await crypto.subtle.digest("SHA-256", data)
  return Array.from(new Uint8Array(hashBuffer))
    .map(b => b.toString(16).padStart(2, "0"))
    .join("")
}

// ─── Auth (with in-isolate caching) ─────────────────────────────────────────
// Every authenticated request used to pay 2 serial Supabase round trips
// (auth/v1/user + profiles). Cache the resolved AuthUser per bearer token for
// a short TTL: chat polls hit this constantly. Role/ban changes propagate
// within TTL_MS; ban checks on message POST still hit the DB live.
const AUTH_TTL_MS = 60_000
// Rejected tokens are cached too (shorter): without this, a flood of garbage
// bearer tokens costs 2-3 service-key Supabase round trips per request.
const AUTH_NEGATIVE_TTL_MS = 15_000
const AUTH_CACHE_MAX = 500
const authCache = new Map<string, { user: AuthUser | null; expires: number }>()

function cacheGet(token: string): AuthUser | null | undefined {
  const hit = authCache.get(token)
  if (hit && hit.expires > Date.now()) return hit.user
  if (hit) authCache.delete(token)
  return undefined
}

function cacheSet(token: string, user: AuthUser | null) {
  if (authCache.size >= AUTH_CACHE_MAX) authCache.clear() // crude but bounded
  authCache.set(token, { user, expires: Date.now() + (user ? AUTH_TTL_MS : AUTH_NEGATIVE_TTL_MS) })
}

/** Invalidate cached auth for a user (call after profile/role/ban changes).
 * In-isolate only: other isolates converge within AUTH_TTL_MS. */
export function invalidateAuthCache(userId: string) {
  for (const [token, entry] of authCache) {
    if (entry.user?.id === userId) authCache.delete(token)
  }
}

/** Fails CLOSED: if the ban state can't be read, the caller's write is refused
 * (thrown → dispatcher 500 with requestId) rather than silently allowed. */
export async function checkBanStatus(env: Env, userId: string): Promise<{ banned: boolean; reason?: string }> {
  const res = await supabaseRest(env, `profiles?id=eq.${userId}&select=ban_type,ban_expires_at,ban_reason`)
  if (!res.ok) throw new Error(`ban status lookup failed: ${res.status}`)
  const rows = await res.json<BanProfile[]>()
  const profile = rows[0]
  if (!profile || !profile.ban_type || profile.ban_type === "none") return { banned: false }
  if (profile.ban_type === "temporary" && profile.ban_expires_at) {
    if (new Date(profile.ban_expires_at) <= new Date()) return { banned: false }
  }
  return { banned: true, reason: profile.ban_reason ?? undefined }
}

export interface NamedProfile { id: string; username: string; role: string }

/** Everyone whose username matches, ignoring case (chatter pages match names
 * that way too, so `Abbas` and `abbas` must be one person). Null when Supabase
 * couldn't answer: callers must not read that as "nobody has it". */
export async function profilesNamed(env: Env, username: string): Promise<NamedProfile[] | null> {
  const res = await supabaseRest(env, `profiles?username=ilike.${encodeURIComponent(username)}&select=id,username,role`)
  if (!res.ok) {
    console.error(`[upstream] username lookup: ${res.status} ${(await res.text().catch(() => "")).slice(0, 300)}`)
    return null
  }
  // ilike treats _ % and * as wildcards; only a real match counts.
  const want = username.toLowerCase()
  return (await res.json<NamedProfile[]>()).filter((p) => p.username?.toLowerCase() === want)
}

export async function buildAuthUser(env: Env, userId: string, email: string | null): Promise<AuthUser | null> {
  const profileRes = await supabaseRest(env, `profiles?id=eq.${userId}&select=role,username,bio,avatar_url,created_at,name_color`)
  if (!profileRes.ok) {
    console.error(`[auth] profile fetch failed for ${userId}: ${profileRes.status}`)
    return null
  }
  const profiles = await profileRes.json<ProfileData[]>()
  const profile = profiles?.[0]

  // Auto-create profile if none exists (first login after magic link)
  if (!profile) {
    if (!email) return null  // API key path — no profile means invalid key user
    await supabaseRest(env, "profiles", "POST", { id: userId, email, role: "pending" })
    return { id: userId, role: "pending", email, username: null, bio: null, avatar_url: null, created_at: null, name_color: null }
  }

  return {
    id: userId,
    role: profile.role ?? "pending",
    email: email ?? "",
    username: profile.username,
    bio: profile.bio,
    avatar_url: profile.avatar_url,
    created_at: profile.created_at,
    name_color: profile.name_color ?? null,
  }
}

export async function verifyAuth(
  request: Request,
  env: Env,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<AuthUser | null> {
  const authHeader = request.headers.get("Authorization")
  if (!authHeader?.startsWith("Bearer ") || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) return null

  const token = authHeader.slice(7)
  if (!token || token.length > 4096) return null
  const cached = cacheGet(token)
  if (cached !== undefined) return cached

  // Fast path: API keys start with sk_ — skip JWT attempt
  if (!token.startsWith("sk_")) {
    const userRes = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_SERVICE_KEY },
    })
    if (userRes.ok) {
      const user = await userRes.json<{ id: string; email: string }>()
      const authUser = await buildAuthUser(env, user.id, user.email)
      // Don't negative-cache a profile-fetch failure: that's our outage, not a bad token.
      if (authUser) cacheSet(token, authUser)
      return authUser
    }
    // A JWT-shaped token that Supabase rejected is not an API key either.
    if (token.split(".").length === 3) {
      if (userRes.status === 401 || userRes.status === 403) cacheSet(token, null)
      return null
    }
  }

  // Try as API key — strip sk_ prefix if present
  const apiKeyRaw = token.startsWith("sk_") ? token.slice(3) : token
  const keyHash = await hashApiKey(apiKeyRaw)
  const keyRow = await siteDb(env)
    .prepare("SELECT id, user_id FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL")
    .bind(keyHash).first<{ id: string; user_id: string }>()
  if (!keyRow) {
    cacheSet(token, null)
    return null
  }

  // last_used_at bookkeeping — background work, must be registered with
  // waitUntil or the runtime may cancel it after the response is sent.
  const touch = siteDb(env).prepare("UPDATE api_keys SET last_used_at = ? WHERE key_hash = ?")
    .bind(nowIso(), keyHash).run().catch((e) => console.error("[auth] api-key last_used_at update failed:", e))
  if (waitUntil) waitUntil(touch)

  const user = await buildAuthUser(env, keyRow.user_id, null)
  if (!user) return null
  // A key never carries admin power, whoever made it: one leaked from a chat bot
  // must not be able to commit to master, read emails or mint more keys. Capping
  // the role covers every check, in the route table and inside handlers alike.
  const authUser: AuthUser = { ...user, role: user.role === "admin" ? "editor" : user.role, apiKeyId: keyRow.id }
  cacheSet(token, authUser)
  return authUser
}
