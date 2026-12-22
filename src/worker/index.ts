import { Env, RouteCtx } from "./types"
import { corsHeaders, applyApiHeaders, checkBanStatus, jsonResponse, supabaseRest, verifyAuth } from "./lib"
import { getContentIndex, getOgManifest, slugFromPathname, resolveSlugCaseInsensitive, injectMetaTags, getPrerenderFragment, injectPrerender } from "./meta"
import { handleAuthMe, handleUpdateProfile, handleAvatarUpload, handleAvatar, handleRegister } from "./auth"
import { handleSubmit, handleEdit, handleNew, handleBookmarks, handleLockStatus, handleUserProfile } from "./wiki"
import {
  handleChatRooms, handleChatMessages, handleChatMessageById, handleChatPins, handleChatPin,
  handleChatReactions, handleChatSearch, handleChatUserMini, handleChatClaim, handleChatBan,
  handleGifSearch, handleChessGif, handleUserClaim, handleClaimBySlug,
} from "./chat"
import { handleChatCommand } from "./chatBot"

import { handleApiKeys } from "./keys"
import { handleAdmin } from "./admin"
import { addSecurityHeaders } from "./security"
import { handleMusicAsset } from "./media"
import { handleChatLive } from "./chatLive"
import { handleRestores } from "./restores"
import { handleWidgetNews, handleWidgetWeather } from "./widgets"
import {
  handleWriteDayGet, handleWriteDayPut, handleWriteDayDelete, handleWriteDays, handleWriteRevisions,
  handleWriteJot, handleWriteMedia, handleWriteMediaGet, handleWriteCommit, handleWriteFont,
} from "./write"
import { handleDeskCapture, handleDeskGet, handleDeskPut } from "./desk"

/**
 * Route table with declarative middleware:
 *  - auth: "user" resolves + requires a logged-in user; "admin" additionally
 *    requires role === "admin". Handlers receive the resolved user via ctx.auth
 *    and never call verifyAuth themselves. API keys never pass "admin": verifyAuth
 *    caps a key's role at "editor", so admin work needs a signed-in session.
 *  - Write methods (POST/PUT/PATCH/DELETE) are rate-limited per user/IP when
 *    the WRITE_LIMITER binding is configured (no-op otherwise).
 *  - Bans: every authenticated write from a currently-banned user is refused
 *    with 403 before the handler runs. Deny by default, so a new write route
 *    is covered without anyone remembering to opt in; `allowBanned` marks the
 *    few deliberate exceptions. Fails closed: an unreadable ban state is a
 *    500, not an allow.
 *  - The dispatcher owns CORS, security headers, and the error boundary: a
 *    thrown handler becomes a logged, correlatable JSON 500 instead of a bare
 *    exception with no CORS headers.
 */
interface Route {
  method?: string
  pattern: RegExp
  auth?: "user" | "admin"
  /** Let banned users write here (private, self-only data). */
  allowBanned?: boolean
  handler: (ctx: RouteCtx) => Promise<Response>
}

const routes: Route[] = [
  { method: "GET", pattern: /^\/api\/music\/(audio|covers)\/([a-z0-9][a-z0-9._-]*)$/i, handler: handleMusicAsset },
  { method: "HEAD", pattern: /^\/api\/music\/(audio|covers)\/([a-z0-9][a-z0-9._-]*)$/i, handler: handleMusicAsset },
  { method: "GET", pattern: /^\/api\/widgets\/news$/, handler: handleWidgetNews },
  { method: "GET", pattern: /^\/api\/widgets\/weather$/, handler: handleWidgetWeather },
  { method: "GET", pattern: /^\/api\/chat\/rooms$/, auth: "user", handler: handleChatRooms },
  { method: "POST", pattern: /^\/api\/chat\/rooms$/, auth: "admin", handler: handleChatRooms },
  { method: "PATCH", pattern: /^\/api\/chat\/rooms\/[^/]+$/, auth: "admin", handler: handleChatRooms },
  { pattern: /^\/api\/chat\/messages$/, auth: "user", handler: handleChatMessages },
  { pattern: /^\/api\/chat\/messages\/[^/]+\/pin$/, auth: "admin", handler: handleChatPin },
  { method: "GET", pattern: /^\/api\/chat\/messages\/([^/]+)$/, auth: "user", handler: handleChatMessageById },
  { pattern: /^\/api\/chat\/messages\/[^/]+$/, auth: "user", handler: handleChatMessages },
  { method: "GET", pattern: /^\/api\/chat\/pins$/, auth: "user", handler: handleChatPins },
  { pattern: /^\/api\/chat\/reactions$/, auth: "user", handler: handleChatReactions },
  { method: "GET", pattern: /^\/api\/chat\/search$/, auth: "user", handler: handleChatSearch },
  { method: "GET", pattern: /^\/api\/chat\/users\/([^/]+)\/mini$/, handler: handleChatUserMini },
  { method: "POST", pattern: /^\/api\/chat\/claim$/, auth: "user", handler: handleChatClaim },
  { method: "POST", pattern: /^\/api\/chat\/(ban|unban)$/, auth: "admin", handler: handleChatBan },
  { method: "GET", pattern: /^\/api\/chat\/gif-search$/, auth: "user", handler: handleGifSearch },
  { method: "POST", pattern: /^\/api\/chess\/gif$/, handler: handleChessGif },
  { method: "POST", pattern: /^\/api\/chat\/command$/, auth: "user", handler: handleChatCommand },

  { method: "POST", pattern: /^\/api\/submit$/, handler: handleSubmit },
  { method: "GET", pattern: /^\/api\/auth\/me$/, auth: "user", handler: handleAuthMe },
  { method: "PUT", pattern: /^\/api\/auth\/profile$/, auth: "user", handler: handleUpdateProfile },
  { method: "POST", pattern: /^\/api\/profile\/avatar$/, auth: "user", handler: handleAvatarUpload },
  { method: "GET", pattern: /^\/api\/avatar\/([0-9a-f-]{36})\.(jpg|png|webp|gif)$/, handler: handleAvatar },
  { method: "POST", pattern: /^\/api\/auth\/register$/, handler: handleRegister },

  { method: "GET", pattern: /^\/api\/users\/([^/]+)\/claim$/, handler: handleUserClaim },
  { method: "GET", pattern: /^\/api\/claims\/by-slug\/(.+)$/, handler: handleClaimBySlug },
  { method: "GET", pattern: /^\/api\/user\/(.+)$/, handler: handleUserProfile },

  { method: "POST", pattern: /^\/api\/edit$/, auth: "user", handler: handleEdit },
  { method: "POST", pattern: /^\/api\/new$/, auth: "user", handler: handleNew },
  { method: "GET", pattern: /^\/api\/lock-status$/, handler: handleLockStatus },

  { pattern: /^\/api\/bookmarks/, auth: "user", allowBanned: true, handler: handleBookmarks },
  { pattern: /^\/api\/os\/restores$/, auth: "user", allowBanned: true, handler: handleRestores },

  { pattern: /^\/api\/(keys|admin\/api-keys)(\/[^/]+)?$/, auth: "user", allowBanned: true, handler: handleApiKeys },

  { pattern: /^\/api\/admin\//, auth: "admin", handler: handleAdmin },
  // The /write desk (owner's daily notes): drafts in D1, commit on demand.
  { method: "GET", pattern: /^\/api\/write\/font\/(regular|semibold)$/, handler: handleWriteFont },
  { method: "GET", pattern: /^\/api\/write\/days$/, auth: "admin", handler: handleWriteDays },
  { method: "GET", pattern: /^\/api\/write\/day\/([0-9-]{10})$/, auth: "admin", handler: handleWriteDayGet },
  { method: "PUT", pattern: /^\/api\/write\/day\/([0-9-]{10})$/, auth: "admin", handler: handleWriteDayPut },
  { method: "DELETE", pattern: /^\/api\/write\/day\/([0-9-]{10})$/, auth: "admin", handler: handleWriteDayDelete },
  { method: "GET", pattern: /^\/api\/write\/day\/([0-9-]{10})\/revisions$/, auth: "admin", handler: handleWriteRevisions },
  { method: "POST", pattern: /^\/api\/write\/jot$/, auth: "admin", handler: handleWriteJot },
  { method: "POST", pattern: /^\/api\/write\/media$/, auth: "admin", handler: handleWriteMedia },
  { method: "GET", pattern: /^\/api\/write\/media\/([0-9-]{10})\/([a-z0-9.-]+)$/, auth: "admin", handler: handleWriteMediaGet },
  { method: "POST", pattern: /^\/api\/write\/commit$/, auth: "admin", handler: handleWriteCommit },
  { method: "GET", pattern: /^\/api\/desk$/, auth: "admin", handler: handleDeskGet },
  { method: "PUT", pattern: /^\/api\/desk$/, auth: "admin", handler: handleDeskPut },
  { method: "POST", pattern: /^\/api\/desk\/capture$/, auth: "admin", handler: handleDeskCapture },
]

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

async function dispatch(request: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  const requestId = crypto.randomUUID().slice(0, 8)

  for (const route of routes) {
    if (route.method && route.method !== request.method) continue
    const match = url.pathname.match(route.pattern)
    if (!match) continue

    const waitUntil = (p: Promise<unknown>) => ctx.waitUntil(p)
    // One boundary around the whole pipeline: auth resolution and the ban
    // lookup hit Supabase too, and used to escape as bare exceptions with no
    // CORS headers or requestId.
    try {
      const auth = route.auth ? await verifyAuth(request, env, waitUntil) : null
      if (route.auth && !auth) return jsonResponse({ error: "Unauthorized" }, 401)
      if (route.auth === "admin" && auth!.role !== "admin") {
        return jsonResponse({ error: auth!.apiKeyId ? "API keys can't do admin work: sign in instead" : "Admin access required" }, 403)
      }

      const isWrite = WRITE_METHODS.has(request.method)
      // Admins can't be banned (handleChatBan refuses), so skip their lookup.
      if (auth && isWrite && !route.allowBanned && auth.role !== "admin") {
        const ban = await checkBanStatus(env, auth.id)
        if (ban.banned) return jsonResponse({ error: ban.reason ?? "You are banned" }, 403)
      }

      // Rate-limit writes: per user when authed, per IP otherwise.
      if (isWrite && env.WRITE_LIMITER) {
        const key = auth?.id ?? request.headers.get("CF-Connecting-IP") ?? "anon"
        try {
          const { success } = await env.WRITE_LIMITER.limit({ key })
          if (!success) return jsonResponse({ error: "Too many requests — slow down" }, 429)
        } catch (e) {
          console.error(`[${requestId}] rate-limiter error (allowing request):`, e)
        }
      }

      return await route.handler({ request, env, url, match, auth, waitUntil })
    } catch (err) {
      console.error(`[${requestId}] ${request.method} ${url.pathname} handler threw:`, err)
      return jsonResponse({ error: "Internal error", requestId }, 500)
    }
  }

  return jsonResponse({ error: "Not found" }, 404)
}

export default {
  /**
   * Daily (wrangler.toml [triggers]): one tiny query so Supabase's free tier,
   * which pauses a project after a week without database activity, never
   * takes logins down again (it did on 2026-12-09). Failure is logged, loudly.
   */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      try {
        const res = await supabaseRest(env, "profiles?select=id&limit=1")
        if (!res.ok) console.error(`[keepalive] Supabase answered ${res.status}: ${(await res.text()).slice(0, 200)}`)
        else console.log("[keepalive] Supabase is awake")
      } catch (err) {
        console.error("[keepalive] Supabase unreachable (paused?):", err)
      }
    })())
  },

  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get("Origin")

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) })
    }

    // A WebSocket upgrade must reach the client as-is: applyApiHeaders would
    // rebuild the 101 and drop the socket.
    if (url.pathname === "/api/chat/live") {
      try {
        return await handleChatLive(request, env, url)
      } catch (err) {
        console.error("[chat] live upgrade threw:", err)
        return jsonResponse({ error: "Internal error" }, 500)
      }
    }

    if (url.pathname.startsWith("/api/")) {
      const response = await dispatch(request, env, ctx, url)
      return applyApiHeaders(response, origin)
    }

    if (!env.ASSETS) {
      return new Response("Not found (no ASSETS binding in dev)", { status: 404 })
    }

    const response = await env.ASSETS.fetch(request)

    const contentType = response.headers.get("content-type") ?? ""
    if (request.method !== "GET" || !contentType.includes("text/html")) {
      return response
    }

    const html = await response.text()
    const isWiki = url.hostname.includes("wiki.subsurfaces.net")
    const requestSlug = slugFromPathname(url.pathname, isWiki)
    const [index, ogCards] = await Promise.all([getContentIndex(env.ASSETS), getOgManifest(env.ASSETS)])
    // Meta tags must be built from the CANONICAL slug, not the casing the visitor
    // happened to use: `/og/<slug>.png` is a static asset and CF serves those
    // case-sensitively, so `/abbas` would emit og:image=/og/abbas.png → 404 while
    // `/Abbas` worked. Same for og:url/canonical, which otherwise varied by inbound
    // link casing and split one page into two canonicals. (ROADMAP §28.16)
    const canonicalSlug = resolveSlugCaseInsensitive(index, requestSlug) ?? requestSlug
    const meta = index[canonicalSlug] ?? null

    const prerenderHtml = await getPrerenderFragment(env.ASSETS, canonicalSlug)

    let injected = injectMetaTags(html, meta ?? {}, canonicalSlug, url.origin, ogCards)
    if (prerenderHtml) {
      injected = injectPrerender(injected, prerenderHtml)
    }

    const headers = new Headers(response.headers)
    addSecurityHeaders(headers)

    return new Response(injected, { status: response.status, headers })
  },
} satisfies ExportedHandler<Env>
