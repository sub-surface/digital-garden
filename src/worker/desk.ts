/**
 * /api/desk — the owner's desk (content/desk.md, see src/lib/desk-source.ts),
 * edited from the prompt.
 *
 * The prompt stages edits in the browser and publishes them in one go, so a
 * session of `desk reading …`, `desk making …` is ONE commit and one deploy.
 * Both routes are admin-only (the dispatcher enforces it) and touch exactly
 * one path, DESK_REPO_PATH; nothing here takes a path from the client.
 *
 * Conflicts: the client sends the source it started from (`base`). If master's
 * desk differs from it (an Obsidian edit pushed meanwhile), the publish is
 * refused with master's version rather than overwriting it, and GitHub's own
 * blob-sha check covers the race between our read and our write.
 */
import type { RouteCtx } from "./types"
import { CONTENT_REPO, base64Utf8, bytesBase64, ghApi, jsonResponse, readJson, upstreamError } from "./lib"
import { DESK_MAX_SOURCE, DESK_REPO_PATH, parseDesk } from "../lib/desk-source"
import { SEEDLING_DIR, SEEDLING_MAX_TEXT, seedlingFileName, seedlingSource } from "../lib/seedling"

async function readDesk(ctx: RouteCtx): Promise<{ source: string; sha: string } | Response> {
  const res = await ghApi(ctx.env)(`${CONTENT_REPO}/contents/${DESK_REPO_PATH}?ref=master`, "GET")
  if (res.status === 404) return jsonResponse({ error: "There is no content/desk.md on master yet" }, 404)
  if (!res.ok) return upstreamError("desk read", res, "Could not read the desk from GitHub", 502)
  const file = await res.json<{ content: string; sha: string }>()
  return { source: base64Utf8(file.content), sha: file.sha }
}

/** GET /api/desk → { source, sha }: the desk as it is on master. */
export async function handleDeskGet(ctx: RouteCtx): Promise<Response> {
  const desk = await readDesk(ctx)
  return desk instanceof Response ? desk : jsonResponse(desk)
}

/** PUT /api/desk { source, base, summary? } → { commit, url } or 409 { conflict, repo }. */
export async function handleDeskPut(ctx: RouteCtx): Promise<Response> {
  const body = await readJson<{ source: unknown; base: unknown; summary?: unknown }>(ctx.request)
  if (body instanceof Response) return body
  if (typeof body.source !== "string" || typeof body.base !== "string") return jsonResponse({ error: "source and base are required" }, 400)
  if (body.source.length > DESK_MAX_SOURCE) return jsonResponse({ error: "The desk is too long" }, 413)
  const desk = parseDesk(body.source)
  if (!desk.head || !/^title:/m.test(desk.head)) return jsonResponse({ error: "The desk needs its frontmatter (a title)" }, 400)

  const repo = await readDesk(ctx)
  if (repo instanceof Response) return repo
  const norm = (s: string) => s.replace(/\r\n/g, "\n")
  if (norm(repo.source) === norm(body.source)) return jsonResponse({ unchanged: true })
  if (norm(repo.source) !== norm(body.base)) {
    return jsonResponse({ error: "The desk changed on master since you started", conflict: true, repo: repo.source }, 409)
  }

  const summary = typeof body.summary === "string" ? body.summary.replace(/\s+/g, " ").trim().slice(0, 72) : ""
  const res = await ghApi(ctx.env)(`${CONTENT_REPO}/contents/${DESK_REPO_PATH}`, "PUT", {
    message: `desk: ${summary || "tidy the desk"}\n\nPublished from the prompt.`,
    content: bytesBase64(new TextEncoder().encode(body.source)),
    sha: repo.sha,
    branch: "master",
  })
  if (res.status === 409 || res.status === 422) {
    return jsonResponse({ error: "The desk changed on master just now; try again", conflict: true }, 409)
  }
  if (!res.ok) return upstreamError("desk commit", res, "Could not commit the desk", 502)
  const made = await res.json<{ commit: { sha: string; html_url: string } }>()
  return jsonResponse({ commit: made.commit.sha, url: made.commit.html_url })
}

/**
 * POST /api/desk/capture { title, text? } → { commit, path }: a new seedling
 * in content/Seedlings/ (src/lib/seedling.ts). Never overwrites: a title
 * that's taken is a 409, and the path is built here from the title alone.
 *
 * `private: true` keeps a seedling off the site, not off the internet: this
 * commits to a public repository, where anyone can read it. The prompt says so
 * every time (siteCommands.ts).
 */
export async function handleDeskCapture(ctx: RouteCtx): Promise<Response> {
  const body = await readJson<{ title: unknown; text?: unknown }>(ctx.request)
  if (body instanceof Response) return body
  if (typeof body.title !== "string") return jsonResponse({ error: "A seedling needs a title" }, 400)
  const text = typeof body.text === "string" ? body.text : ""
  if (text.length > SEEDLING_MAX_TEXT) return jsonResponse({ error: "That's more than a seedling; write it in Obsidian" }, 413)
  const file = seedlingFileName(body.title)
  if (!file) return jsonResponse({ error: "A seedling needs a title" }, 400)
  const path = `${SEEDLING_DIR}/${file}`
  const url = `${CONTENT_REPO}/contents/${path.split("/").map(encodeURIComponent).join("/")}`

  const existing = await ghApi(ctx.env)(`${url}?ref=master`, "GET")
  if (existing.ok) return jsonResponse({ error: `There's already a seedling called "${file.slice(0, -3)}"`, conflict: true }, 409)
  if (existing.status !== 404) return upstreamError("seedling check", existing, "Could not reach the vault", 502)

  const today = new Date().toISOString().slice(0, 10)
  const res = await ghApi(ctx.env)(url, "PUT", {
    message: `seedling: ${file.slice(0, -3)}\n\nCaptured from the prompt.`,
    content: bytesBase64(new TextEncoder().encode(seedlingSource(body.title, text, today))),
    branch: "master",
  })
  if (res.status === 422) return jsonResponse({ error: "That seedling appeared just now; try another title", conflict: true }, 409)
  if (!res.ok) return upstreamError("seedling commit", res, "Could not plant the seedling", 502)
  const made = await res.json<{ commit: { sha: string } }>()
  return jsonResponse({ commit: made.commit.sha, path })
}
