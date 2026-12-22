/**
 * Everything the Worker talks to, in memory: D1 is a real SQLite built from the
 * real migrations, R2 a map, Supabase and GitHub answers from a stubbed fetch.
 * Tests go through worker.fetch, so routing, auth and the ban check are real.
 */
import { createHash } from "node:crypto"
import { readFileSync, readdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { vi } from "vitest"
import worker from "../src/worker/index"
import { hashApiKey } from "../src/worker/lib"

const MIGRATIONS = "docs/migrations/d1"
export const migration = (name: string) => readFileSync(`${MIGRATIONS}/${name}`, "utf8")
const blobSha = (b: Buffer) => createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex")

export interface Profile {
  id: string; email: string; role: string; username: string | null
  ban_type?: string | null; ban_expires_at?: string | null; ban_reason?: string | null
  [k: string]: unknown
}
interface GitCall { method: string; path: string; body: any }

/** D1's API over SQLite. Yields before each statement, so requests interleave as they really can. */
function d1(sql: DatabaseSync) {
  const prepare = (text: string) => {
    const bound = (args: unknown[]) => {
      for (const a of args) if (a !== null && !["string", "number"].includes(typeof a)) throw new Error(`D1_TYPE_ERROR: ${typeof a} in ${text}`)
      const stmt = () => sql.prepare(text)
      const run = () => ({ results: [] as unknown[], meta: { changes: Number(stmt().run(...(args as string[])).changes) } })
      const all = () => ({ results: stmt().all(...(args as string[])).map((r) => ({ ...r })) })
      return {
        now: () => (/^\s*select/i.test(text) ? all() : run()),
        async first() { await null; return all().results[0] ?? null },
        async all() { await null; return all() },
        async run() { await null; return run() },
      }
    }
    return { bind: (...args: unknown[]) => bound(args), ...bound([]) }
  }
  return {
    prepare,
    async batch(stmts: { now: () => unknown }[]) {
      await null
      sql.exec("BEGIN")
      try { const out = stmts.map((s) => s.now()); sql.exec("COMMIT"); return out } catch (e) { sql.exec("ROLLBACK"); throw e }
    },
  }
}

let users = 0

export function fakeSite() {
  const sql = new DatabaseSync(":memory:")
  for (const f of readdirSync(MIGRATIONS).sort()) sql.exec(migration(f))
  const profiles: Profile[] = []
  /** content repo: path → bytes on master */
  const repo = new Map<string, Buffer>()
  const git: GitCall[] = []
  const blobs = new Map<string, Buffer>()
  const trees = new Map<string, { path: string; sha: string | null }[]>()
  const commits = new Map<string, string>()
  const media = new Map<string, Uint8Array>()
  const assets = new Map<string, string>()
  const live: { room: string; event: any }[] = []
  const hungUp: { room: string; tag: string }[] = []
  let head = "0".repeat(40)
  let n = 0
  const nextSha = () => createHash("sha1").update(String(n++)).digest("hex")
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } })

  function supabase(url: URL, method: string, headers: Headers, body: any): Response {
    if (url.pathname === "/auth/v1/user") {
      const p = profiles.find((x) => `jwt.${x.id}.x` === headers.get("Authorization")?.slice(7))
      return p ? json({ id: p.id, email: p.email }) : json({}, 401)
    }
    const id = url.searchParams.get("id")?.replace(/^eq\./, "")
    const name = url.searchParams.get("username")?.replace(/^ilike\./, "")
    // As LIKE has it: _ stands for any one character.
    const like = name && new RegExp(`^${name.replace(/_/g, ".")}$`, "i")
    const hit = profiles.filter((p) => (!id || p.id === id) && (!like || like.test(p.username ?? "")))
    if (method === "PATCH") { for (const p of hit) Object.assign(p, body); return new Response(null, { status: 204 }) }
    return json(hit)
  }

  function github(url: URL, method: string, body: any): Response {
    const path = decodeURIComponent(url.pathname.replace("/repos/sub-surface/digital-garden/", ""))
    git.push({ method, path, body })
    const file = path.match(/^contents\/(.+)$/)?.[1]
    if (file && method === "GET") {
      const b = repo.get(file)
      return b ? json({ content: b.toString("base64"), sha: blobSha(b) }) : json({}, 404)
    }
    if (file && method === "PUT") return json({}, 201)
    if (path === "git/ref/heads/master") return json({ object: { sha: head } })
    if (path === "git/blobs") {
      const b = Buffer.from(body.content, body.encoding === "base64" ? "base64" : "utf8")
      blobs.set(blobSha(b), b)
      return json({ sha: blobSha(b) }, 201)
    }
    if (path === "git/trees") { const sha = nextSha(); trees.set(sha, body.tree); return json({ sha }, 201) }
    if (path === "git/commits" && method === "POST") { const sha = nextSha(); commits.set(sha, body.tree); return json({ sha, html_url: `https://github.test/${sha}` }, 201) }
    if (path.startsWith("git/commits/")) return json({ tree: { sha: "root" } })
    if (path === "git/refs/heads/master" && method === "PATCH") {
      for (const t of trees.get(commits.get(body.sha)!)!) {
        if (t.sha) repo.set(t.path, blobs.get(t.sha)!)
        else if (!repo.delete(t.path)) return json({ message: "no such path" }, 422)
      }
      head = body.sha
      return json({})
    }
    if (path === "git/refs" || path === "pulls") return json({ html_url: "https://github.test/pull/1" }, 201)
    return json({ message: `unhandled ${method} ${path}` }, 500)
  }

  /** Answers for hosts other than Supabase and GitHub. */
  let elsewhere: (url: URL) => Response = () => json({ success: true }) // Turnstile
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    const method = init.method ?? "GET"
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined
    await null
    if (url.host === "supabase.test") return supabase(url, method, new Headers(init.headers), body)
    if (url.host === "api.github.com") return github(url, method, body)
    return elsewhere(url)
  })

  const env = {
    SUPABASE_URL: "https://supabase.test", SUPABASE_SERVICE_KEY: "service", GITHUB_TOKEN: "gh", TURNSTILE_SECRET_KEY: "ts",
    DB: d1(sql),
    MEDIA: {
      put: async (key: string, bytes: Uint8Array) => { media.set(key, bytes) },
      get: async (key: string) => { const b = media.get(key); return b ? { body: b, arrayBuffer: async () => b.slice().buffer } : null },
    },
    CHAT_ROOMS: {
      idFromName: (room: string) => room,
      get: (room: string) => ({
        broadcast: async (event: string) => { live.push({ room, event: JSON.parse(event) }) },
        hangUp: async (tag: string) => { hungUp.push({ room, tag }) },
        // The real one answers 101, which a Response can't carry in Node.
        fetch: async (_url: string, init: RequestInit) => json({ room, who: JSON.parse(new Headers(init.headers).get("X-Chat-User")!) }),
      }),
    },
    ASSETS: {
      fetch: async (req: string | Request) => {
        const path = new URL(typeof req === "string" ? req : req.url).pathname
        const hit = assets.get(path)
        // As the real binding does (not_found_handling = "single-page-application").
        return new Response(hit ?? assets.get("/index.html") ?? "", { headers: { "Content-Type": hit && path.endsWith(".json") ? "application/json" : "text/html" } })
      },
    },
  }

  async function call(method: string, path: string, opts: { as?: string; body?: unknown; type?: string; headers?: Record<string, string> } = {}) {
    const later: Promise<unknown>[] = []
    const raw = opts.body instanceof Uint8Array
    const res = await worker.fetch(new Request(`https://subsurfaces.net${path}`, {
      method,
      headers: { ...(opts.as ? { Authorization: `Bearer ${opts.as}` } : {}), "Content-Type": opts.type ?? "application/json", ...opts.headers },
      body: opts.body === undefined ? undefined : raw ? (opts.body as BodyInit) : JSON.stringify(opts.body),
    }) as any, env as any, { waitUntil: (p: Promise<unknown>) => { later.push(p) } } as any) as unknown as Response
    const text = await res.text()
    while (later.length) await later.shift()
    let data: any = text
    try { data = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, data }
  }

  return {
    call, sql, profiles, repo, git, media, assets, live, hungUp,
    rows: (q: string, ...args: string[]) => sql.prepare(q).all(...args).map((r) => ({ ...r })) as any[],
    elsewhere: (fn: (url: URL) => Response) => { elsewhere = fn },
    room: (id: string, archived = 0) => { sql.prepare("INSERT INTO rooms (id, name, slug, created_at, archived) VALUES (?, ?, ?, '2026-01-01', ?)").run(id, id, id, archived) },
    message: (id: string, room: string, user: string, username: string, body = "hello") => {
      sql.prepare("INSERT INTO messages (id, room_id, user_id, username, body, created_at) VALUES (?, ?, ?, ?, ?, '2026-01-01')").run(id, room, user, username, body)
    },
    /** Someone signed in; `token` is their session. Ids are new every time: the Worker caches auth by token. */
    user(role: string, username: string | null = null): Profile & { token: string } {
      const id = `00000000-0000-4000-8000-${String(++users).padStart(12, "0")}`
      const p: Profile = { id, role, username, email: `private-${users}@example.test`, bio: null, avatar_url: null, name_color: null, created_at: null, ban_type: null }
      profiles.push(p)
      return Object.assign(p, { token: `jwt.${id}.x` })
    },
    async apiKey(owner: Profile): Promise<string> {
      const raw = createHash("sha256").update(owner.id + n++).digest("hex")
      sql.prepare("INSERT INTO api_keys (id, user_id, key_hash, name, created_at) VALUES (?, ?, ?, 'k', '2026-01-01')").run(`key-${n}`, owner.id, await hashApiKey(raw))
      return `sk_${raw}`
    },
  }
}
