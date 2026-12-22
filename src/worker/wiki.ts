import { AuthUser, Env, ProfileData, RouteCtx } from "./types"
import { CONTENT_REPO, base64Utf8, ghApi, jsonResponse, readJson, supabaseRest, upstreamError, verifyTurnstile, siteDb, nowIso } from "./lib"
import { getContentIndex, chatterImageForUsername, resolveSlugCaseInsensitive } from "./meta"
import { escapeHtml } from "../lib/escape"
import { MAX_PROFILE_IMAGE_BYTES, MAX_PROFILE_IMAGE_LABEL } from "../config/limits"

/** Encode a user-supplied scalar as a safe YAML value. JSON strings are valid
 * YAML, so this neutralises quote/newline/key injection into frontmatter —
 * a crafted submission must not be able to add frontmatter keys or break the
 * prebuild parser after the PR merges. */
function yamlStr(value: string): string {
  return JSON.stringify(value.replace(/[\r\n]+/g, " ").trim())
}

/** Make user text inert inside an MDX body. Content files compile as MDX, so a
 * raw `{expr}` or `<Tag>` in a submission is executable JSX once merged — a
 * reviewed PR used to be the only defence. Backslash escapes are valid
 * CommonMark for ASCII punctuation and MDX honours them. */
function mdxText(value: string): string {
  return value.replace(/[\\{}<>]/g, (c) => `\\${c}`)
}

function utf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ""
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/** Fire-and-forget admin email. Must be registered with waitUntil: a bare
 * promise after the response is returned may be cancelled by the runtime. */
function notifyAdmin(env: Env, waitUntil: RouteCtx["waitUntil"], subject: string, text: string, html: string) {
  if (!env.EMAIL) return
  waitUntil(env.EMAIL.send({
    from: { email: "system@subsurfaces.net", name: "Subsurface Wiki" },
    to: "admin@subsurfaces.net",
    subject,
    text,
    html,
  }).catch((err) => console.error("Email send error:", err)))
}

/** GitHub contents paths: encode each segment. encodeURI leaves `?` and `#`
 * intact, so `Wiki/a#b.md` used to commit to `Wiki/a`. */
function ghPath(path: string): string {
  return path.split("/").map(encodeURIComponent).join("/")
}

interface PrFile { path: string; base64: string; sha?: string; message: string }

/** Branch off master, commit each file, open a PR. Every wiki write path goes
 * through here. If any step after branch creation fails, the branch is deleted
 * so failed submissions don't accumulate as orphan branches. */
async function openPullRequest(
  env: Env,
  branch: string,
  files: PrFile[],
  pr: { title: string; body: string },
): Promise<string> {
  const gh = ghApi(env)
  const refRes = await gh(`${CONTENT_REPO}/git/ref/heads/master`, "GET")
  if (!refRes.ok) throw new Error(`get ref: ${refRes.status} ${(await refRes.text()).slice(0, 200)}`)
  const { object: { sha: masterSha } } = await refRes.json<{ object: { sha: string } }>()

  const branchRes = await gh(`${CONTENT_REPO}/git/refs`, "POST", { ref: `refs/heads/${branch}`, sha: masterSha })
  if (!branchRes.ok) throw new Error(`create branch: ${branchRes.status} ${(await branchRes.text()).slice(0, 200)}`)

  try {
    for (const f of files) {
      const res = await gh(`${CONTENT_REPO}/contents/${ghPath(f.path)}`, "PUT", {
        message: f.message, content: f.base64, branch, ...(f.sha ? { sha: f.sha } : {}),
      })
      if (!res.ok) throw new Error(`commit ${f.path}: ${res.status} ${(await res.text()).slice(0, 200)}`)
    }
    const prRes = await gh(`${CONTENT_REPO}/pulls`, "POST", { ...pr, head: branch, base: "master" })
    if (!prRes.ok) throw new Error(`create PR: ${prRes.status} ${(await prRes.text()).slice(0, 200)}`)
    return (await prRes.json<{ html_url: string }>()).html_url
  } catch (err) {
    await gh(`${CONTENT_REPO}/git/refs/heads/${branch}`, "DELETE")
      .catch((e) => console.error(`[wiki] orphan branch cleanup failed for ${branch}:`, e))
    throw err
  }
}

function branchSuffix(): string {
  return `${Date.now().toString(36)}-${Math.floor(Math.random() * 0xffff).toString(16).padStart(4, "0")}`
}

/** Who made a change, for the pull request: the repo is public, so this is the
 * username (or an opaque stub of the id), never any part of the email. Safe in
 * a branch name and in Markdown. */
function publicName(auth: AuthUser): string {
  return auth.username?.replace(/[^a-zA-Z0-9-]/g, "-") || `editor-${auth.id.slice(0, 8)}`
}

const MAX_CONTENT_CHARS = 200_000

/** Magic-byte check of a base64 image. Returns its extension, or null. */
function sniffImage(base64: string): string | null {
  let head: string
  try { head = atob(base64.slice(0, 16)) } catch { return null }
  const b = (i: number) => head.charCodeAt(i)
  if (b(0) === 0xff && b(1) === 0xd8) return "jpg"
  if (b(0) === 0x89 && b(1) === 0x50) return "png"
  if (head.startsWith("GIF")) return "gif"
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "webp"
  return null
}

const SURVEY_SECTIONS: [string, [string, string][]][] = [
  ["Metaphysics & Epistemology", [
    ["apriori","A priori knowledge"],["abstractObjects","Abstract objects"],["analyticSynthetic","Analytic-synthetic distinction"],
    ["epistemicJustification","Epistemic justification"],["externalWorld","External world"],["freeWill","Free will"],
    ["knowledge","Knowledge"],["knowledgeClaims","Knowledge claims"],["mentalContent","Mental content"],["mind","Mind"],
    ["perceptualExperience","Perceptual experience"],["personalIdentity","Personal identity"],["teletransporter","Teletransporter"],
    ["time","Time"],["truth","Truth"],["vagueness","Vagueness"],
  ]],
  ["Value Theory (Ethics, Politics, & Aesthetics)", [
    ["aestheticValue","Aesthetic value"],["eatingAnimals","Eating animals"],["experienceMachine","Experience machine"],
    ["footbridge","Footbridge"],["gender","Gender"],["meaningOfLife","Meaning of life"],["metaEthics","Meta-ethics"],
    ["moralJudgment","Moral judgment"],["moralMotivation","Moral motivation"],["moralPrinciples","Moral principles"],
    ["normativeEthics","Normative ethics"],["politicalPhilosophy","Political philosophy"],["race","Race"],["trolleyProblem","Trolley problem"],
  ]],
  ["Logic, Language, & Science", [
    ["lawsOfNature","Laws of nature"],["logic","Logic"],["newcomb","Newcomb's problem"],["properNames","Proper names"],["science","Science"],
  ]],
  ["Metaphilosophy & Religion", [
    ["aimOfPhilosophy","Aim of philosophy"],["god","God"],["philosophicalMethods","Philosophical methods"],["philosophicalProgress","Philosophical progress"],
  ]],
]

export async function handleSubmit({ request, env, waitUntil }: RouteCtx): Promise<Response> {
  if (!env.TURNSTILE_SECRET_KEY || !env.GITHUB_TOKEN) {
    return jsonResponse({ error: "Server misconfiguration" }, 500)
  }

  const body = await readJson<Record<string, unknown>>(request)
  if (body instanceof Response) return body
  const str = (k: string) => (typeof body[k] === "string" ? (body[k] as string).trim() : "")

  const name = str("name")
  const username = str("username")
  if (!name || !username || !body.turnstileToken) {
    return jsonResponse({ error: "Missing required fields" }, 400)
  }
  if (name.length > 100 || username.length > 60) return jsonResponse({ error: "Name or username too long" }, 400)

  const safeName = username.replace(/^[^a-zA-Z0-9]+/, "").replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase()
  if (!safeName) return jsonResponse({ error: "Username must contain a letter or digit" }, 400)

  // Validate the image before spending a captcha or any GitHub calls on it.
  const imageBase64 = str("imageBase64")
  let imageExt: string | null = null
  if (imageBase64) {
    // Base64 is 4 characters per 3 bytes, padding aside.
    if (Math.floor(imageBase64.replace(/=+$/, "").length * 0.75) > MAX_PROFILE_IMAGE_BYTES) {
      return jsonResponse({ error: `Image too large — maximum ${MAX_PROFILE_IMAGE_LABEL}` }, 413)
    }
    imageExt = sniffImage(imageBase64)
    if (!imageExt) return jsonResponse({ error: "Image must be JPEG, PNG, GIF or WebP" }, 400)
  }

  if (!(await verifyTurnstile(env, body.turnstileToken, request))) {
    return jsonResponse({ error: "Captcha validation failed" }, 400)
  }

  try {
    const files: PrFile[] = []
    let resolvedImageUrl = /^https:\/\//.test(str("imageUrl")) ? str("imageUrl") : ""
    if (imageBase64 && imageExt) {
      files.push({
        path: `content/Media/Wiki/chatters/${safeName}.${imageExt}`,
        base64: imageBase64,
        message: `wiki: add profile image for ${safeName}`,
      })
      resolvedImageUrl = `/content/Media/Wiki/chatters/${safeName}.${imageExt}`
    }

    const fm = [
      "---",
      `title: ${yamlStr(`${name}'s Profile`)}`,
      `description: ${yamlStr(`Philchat wiki profile for ${name}`)}`,
      "tags: [wiki, chatter]", "type: chatter",
      `username: ${yamlStr(username)}`,
      str("pronouns") ? `pronouns: ${yamlStr(str("pronouns"))}` : null,
      resolvedImageUrl ? `image: ${yamlStr(resolvedImageUrl)}` : null,
      str("tradition") ? `tradition: ${yamlStr(str("tradition"))}` : null,
      str("aos") ? `aos: ${yamlStr(str("aos"))}` : null,
      str("influences") ? `influences: ${yamlStr(str("influences"))}` : null,
      "draft: true", "---",
    ].filter(Boolean).join("\n")

    // Survey answers are single-line list items: a newline would let an answer start
    // its own block (a heading, a fence) and restructure the page.
    const sections = SURVEY_SECTIONS.map(([title, qs]) =>
      `## ${title}\n` + qs.map(([k, l]) => `* **${l}:** ${mdxText(str(k).replace(/\s*\n\s*/g, " ")) || "[no answer]"}`).join("\n")
    ).join("\n\n")

    const notes = str("additionalNotes") ? `\n\n---\n## Additional Notes\n${mdxText(str("additionalNotes"))}` : ""
    const bodySection = str("bodyContent") ? `\n\n${mdxText(str("bodyContent"))}\n\n---\n\n` : ""
    const markdown = `${fm}\n\n# ${mdxText(name)}'s Profile\n\n${bodySection}${sections}${notes}\n`
    if (markdown.length > MAX_CONTENT_CHARS) return jsonResponse({ error: "Submission too long" }, 413)

    files.push({
      path: `content/Wiki/chatters/${safeName}.md`,
      base64: utf8Base64(markdown),
      message: `wiki: add profile submission for ${safeName}`,
    })

    const html_url = await openPullRequest(env, `submit/${safeName}-${branchSuffix()}`, files, {
      title: `Wiki profile: ${safeName}`,
      body: `New wiki profile submission for **${name.replace(/[*_`[\]]/g, "")}** (${safeName}).\n\nSubmitted via wiki.subsurfaces.net/wiki/submit`,
    })

    notifyAdmin(env, waitUntil, `New Profile Submission: ${safeName}`,
      `A new profile has been submitted by ${name} (${safeName}).\n\nReview it here: ${html_url}`,
      `<p>A new profile has been submitted (@${escapeHtml(safeName)}).</p><p><a href="${html_url}">Review Pull Request</a></p>`)

    return jsonResponse({ prUrl: html_url })
  } catch (err) {
    console.error("Submit error:", err)
    return jsonResponse({ error: "Failed to create submission" }, 500)
  }
}

export async function handleUserProfile({ env, match }: RouteCtx): Promise<Response> {
  const username = decodeURIComponent(match[1])
  const profileRes = await supabaseRest(
    env,
    `profiles?username=eq.${encodeURIComponent(username)}&select=id,username,role,bio,avatar_url,created_at,name_color`
  )
  if (!profileRes.ok) return upstreamError("user profile", profileRes, "Failed to fetch profile")
  const profiles = await profileRes.json<(ProfileData & { id: string })[]>()
  if (!profiles.length) return jsonResponse({ error: "User not found" }, 404)

  const profile = profiles[0]

  // Chatter image fallback + edit history are independent — run concurrently.
  const [avatar_url, edits] = await Promise.all([
    (async () => {
      if (profile.avatar_url) return profile.avatar_url
      const index = await getContentIndex(env.ASSETS)
      return chatterImageForUsername(index, username)
    })(),
    (async () => {
      const { results } = await siteDb(env)
        .prepare("SELECT slug, pr_url, edit_summary, created_at FROM edit_log WHERE user_id = ? ORDER BY created_at DESC LIMIT 50")
        .bind(profile.id).all<{ slug: string; pr_url: string; edit_summary: string | null; created_at: string }>()
      return results
    })(),
  ])

  return jsonResponse({
    username: profile.username,
    role: profile.role,
    bio: profile.bio,
    avatar_url,
    created_at: profile.created_at,
    name_color: profile.name_color ?? null,
    edits,
    editCount: edits.length,
  })
}

function requireEditor(role: string): Response | null {
  return role === "editor" || role === "admin" ? null : jsonResponse({ error: "Unauthorized" }, 403)
}

async function logEdit(env: Env, slug: string, userId: string, prUrl: string, editSummary: string) {
  // The PR exists either way; a missing log row is worth a loud log line, not a failed request.
  try {
    await siteDb(env).prepare("INSERT INTO edit_log (slug, user_id, pr_url, edit_summary, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(slug, userId, prUrl, editSummary || null, nowIso()).run()
  } catch (e) {
    console.error(`[wiki] edit_log insert failed for ${prUrl}:`, e)
  }
}

/**
 * POST /api/edit { slug, base, content, editSummary, turnstileToken } → { prUrl }.
 * `base` is the page source the editor started from. If master's copy differs
 * (another edit merged, or an Obsidian push the site hasn't deployed yet), the
 * edit is refused with 409 { conflict, current }: a PR built on it would put the
 * old text back without a merge conflict to show for it.
 */
export async function handleEdit({ request, env, auth, waitUntil }: RouteCtx): Promise<Response> {
  const denied = requireEditor(auth!.role)
  if (denied) return denied

  const body = await readJson<{ slug: string; base: string; content: string; turnstileToken: string; editSummary: string }>(request)
  if (body instanceof Response) return body
  if (typeof body.slug !== "string" || !body.slug.trim() || typeof body.content !== "string" || !body.content.trim()) {
    return jsonResponse({ error: "Missing required fields" }, 400)
  }
  if (typeof body.base !== "string") {
    return jsonResponse({ error: "This editor is out of date. Copy your text, reload the page and submit again." }, 400)
  }
  if (body.content.length > MAX_CONTENT_CHARS) return jsonResponse({ error: "Content too long" }, 413)
  const editSummary = typeof body.editSummary === "string" ? body.editSummary.trim().slice(0, 200) : ""

  // Resolve through the content index: the request slug carries whatever casing
  // the visitor's URL had, but GitHub paths are case-sensitive (`wiki/about`
  // used to miss `content/Wiki/About.md`). The index also limits edits to
  // published wiki notes — not essays, private notes, or arbitrary repo paths.
  const index = await getContentIndex(env.ASSETS)
  const slug = resolveSlugCaseInsensitive(index, body.slug.trim())
  const contentPath = slug ? index[slug].contentPath : undefined
  if (!slug || !contentPath || !/^wiki\//i.test(slug)) {
    return jsonResponse({ error: "Only published wiki pages can be edited" }, 404)
  }

  if (!(await verifyTurnstile(env, body.turnstileToken, request))) {
    return jsonResponse({ error: "Captcha validation failed" }, 400)
  }

  // Fails closed: an unreadable lock table must not let edits through to locked pages.
  // Case-insensitive: locks are keyed by whatever casing the admin typed.
  // (page_locks.slug is COLLATE NOCASE.) A D1 failure throws: fails closed.
  if (await siteDb(env).prepare("SELECT 1 FROM page_locks WHERE slug = ?").bind(slug).first()) {
    return jsonResponse({ error: "This page is locked" }, 403)
  }

  try {
    const filePath = `content/${contentPath}`
    const fileRes = await ghApi(env)(`${CONTENT_REPO}/contents/${ghPath(filePath)}?ref=master`, "GET")
    if (!fileRes.ok) return upstreamError("edit source lookup", fileRes, "Could not find the source file on GitHub", 404)
    const { sha, content: onMaster } = await fileRes.json<{ sha: string; content: string }>()
    const current = base64Utf8(onMaster)
    const norm = (s: string) => s.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
    if (norm(current) !== norm(body.base)) {
      return jsonResponse({ error: "This page changed after you opened it", conflict: true, current }, 409)
    }

    const who = publicName(auth!)
    const html_url = await openPullRequest(env, `edit/${who.toLowerCase()}-${branchSuffix()}`, [{
      path: filePath,
      base64: utf8Base64(body.content),
      sha,
      message: editSummary ? `wiki: edit ${slug} — ${editSummary}` : `wiki: edit ${slug}`,
    }], {
      title: `Wiki edit: ${slug.split("/").pop()?.replace(/-/g, " ")}`,
      body: `Edit to **${slug}** by ${who}.${editSummary ? `\n\n**Summary:** ${editSummary}` : ""}\n\nSubmitted via wiki editor.`,
    })

    await logEdit(env, slug, auth!.id, html_url, editSummary)
    notifyAdmin(env, waitUntil, `New Wiki Edit: ${slug}`,
      `An edit to ${slug} was submitted by ${auth!.email}.\n\nReview it here: ${html_url}`,
      `<p>An edit to <strong>${escapeHtml(slug)}</strong> was submitted by ${escapeHtml(auth!.email)}.</p><p><a href="${html_url}">Review Pull Request</a></p>`)

    return jsonResponse({ prUrl: html_url })
  } catch (err) {
    console.error("Edit error:", err)
    return jsonResponse({ error: "Failed to create edit" }, 500)
  }
}

export async function handleNew({ request, env, auth, waitUntil }: RouteCtx): Promise<Response> {
  const denied = requireEditor(auth!.role)
  if (denied) return denied

  const body = await readJson<{ title: string; filePath: string; content: string; turnstileToken: string; editSummary: string; articleType: string }>(request)
  if (body instanceof Response) return body
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : ""
  if (!title || typeof body.filePath !== "string" || typeof body.content !== "string" || !body.content.trim()) {
    return jsonResponse({ error: "Missing required fields" }, 400)
  }
  if (body.content.length > MAX_CONTENT_CHARS) return jsonResponse({ error: "Content too long" }, 413)

  // A markdown file under content/Wiki/ — no traversal, no empty segments.
  const filePath = body.filePath.trim()
  if (!/^content\/Wiki\/.+\.mdx?$/.test(filePath) || filePath.includes("..") || filePath.includes("//") || filePath.includes("\\")) {
    return jsonResponse({ error: "Invalid file path" }, 400)
  }
  const editSummary = typeof body.editSummary === "string" ? body.editSummary.trim().slice(0, 200) : ""
  const articleType = typeof body.articleType === "string" && body.articleType ? body.articleType.slice(0, 40) : "misc"

  if (!(await verifyTurnstile(env, body.turnstileToken, request))) {
    return jsonResponse({ error: "Captcha validation failed" }, 400)
  }

  try {
    const who = publicName(auth!)
    const html_url = await openPullRequest(env, `new/${who.toLowerCase()}-${branchSuffix()}`, [{
      path: filePath,
      base64: utf8Base64(body.content),
      message: `wiki: add ${title}`,
    }], {
      title: `Wiki new: ${title}`,
      body: `New wiki article: **${title}** (${articleType}) by ${who}.${editSummary ? `\n\n**Summary:** ${editSummary}` : ""}\n\nSubmitted via wiki editor.`,
    })

    const slug = filePath.replace(/^content\//, "").replace(/\.mdx?$/, "")
    await logEdit(env, slug, auth!.id, html_url, editSummary)
    notifyAdmin(env, waitUntil, `New Article: ${title}`,
      `A new article "${title}" was submitted by ${auth!.email}.\n\nReview it here: ${html_url}`,
      `<p>A new article <strong>${escapeHtml(title)}</strong> was submitted by ${escapeHtml(auth!.email)}.</p><p><a href="${html_url}">Review Pull Request</a></p>`)

    return jsonResponse({ prUrl: html_url })
  } catch (err) {
    console.error("New article error:", err)
    return jsonResponse({ error: "Failed to create article" }, 500)
  }
}

export async function handleBookmarks({ request, env, url, auth }: RouteCtx): Promise<Response> {
  const pathname = url.pathname

  // GET /api/bookmarks — list own bookmarks
  if (pathname === "/api/bookmarks" && request.method === "GET") {
    const { results } = await siteDb(env)
      .prepare("SELECT slug, title, added_at FROM bookmarks WHERE user_id = ? ORDER BY added_at DESC").bind(auth!.id).all()
    return jsonResponse(results)
  }

  // POST /api/bookmarks — add bookmark
  if (pathname === "/api/bookmarks" && request.method === "POST") {
    const body = await readJson<{ slug: string; title: string }>(request)
    if (body instanceof Response) return body
    if (typeof body.slug !== "string" || !body.slug.trim() || typeof body.title !== "string" || !body.title.trim()) {
      return jsonResponse({ error: "slug and title required" }, 400)
    }
    // Already bookmarked is fine.
    await siteDb(env).prepare("INSERT INTO bookmarks (user_id, slug, title, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .bind(auth!.id, body.slug.trim().slice(0, 300), body.title.trim().slice(0, 300), nowIso()).run()
    return jsonResponse({ ok: true })
  }

  // DELETE /api/bookmarks/:slug — remove bookmark
  if (pathname.startsWith("/api/bookmarks/") && request.method === "DELETE") {
    const slug = decodeURIComponent(pathname.slice("/api/bookmarks/".length))
    await siteDb(env).prepare("DELETE FROM bookmarks WHERE user_id = ? AND slug = ?").bind(auth!.id, slug).run()
    return jsonResponse({ ok: true })
  }

  // POST /api/bookmarks/migrate — bulk-import from localStorage on first login
  if (pathname === "/api/bookmarks/migrate" && request.method === "POST") {
    const body = await readJson<{ bookmarks: { slug: string; title: string; addedAt: string }[] }>(request)
    if (body instanceof Response) return body
    if (!Array.isArray(body.bookmarks)) return jsonResponse({ error: "bookmarks array required" }, 400)
    const valid = body.bookmarks
      .filter((b) => typeof b?.slug === "string" && b.slug.trim() && typeof b.title === "string" && b.title.trim())
      .slice(0, 200)
    // One batch (a single round trip, one transaction); duplicates are ignored.
    if (valid.length > 0) {
      const db = siteDb(env)
      const now = nowIso()
      const stmt = db.prepare("INSERT INTO bookmarks (user_id, slug, title, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
      await db.batch(valid.map((b) => stmt.bind(auth!.id, b.slug.trim().slice(0, 300), b.title.trim().slice(0, 300),
        typeof b.addedAt === "string" && !Number.isNaN(Date.parse(b.addedAt)) ? new Date(b.addedAt).toISOString() : now)))
    }
    return jsonResponse({ ok: true, migrated: valid.length })
  }

  return jsonResponse({ error: "Not found" }, 404)
}

export async function handleLockStatus({ env, url }: RouteCtx): Promise<Response> {
  const slug = url.searchParams.get("slug")
  if (!slug) return jsonResponse({ locked: false })
  // A D1 failure throws (a visible 500), like the edit path: "unlocked" during
  // an outage would invite a whole edit that the POST then refuses.
  const lock = await siteDb(env).prepare("SELECT reason FROM page_locks WHERE slug = ?").bind(slug).first<{ reason: string | null }>()
  return jsonResponse(lock ? { locked: true, reason: lock.reason } : { locked: false })
}
