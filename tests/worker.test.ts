// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("cloudflare:workers", () => ({ DurableObject: class {} }))
import { fakeSite, migration } from "./fakeWorker"

let site: ReturnType<typeof fakeSite>
beforeEach(() => {
  site = fakeSite()
  vi.spyOn(console, "error").mockImplementation(() => undefined)
})
afterEach(() => vi.unstubAllGlobals())

const PNG = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==", "base64"))
const DAY = "2026-12-20"
const note = (body: string, open = true) => `---\ntitle: "20 December: a day"\ndate: ${DAY}\ndescription: ""\ntags:\n  - daily\npublic: ${open}\n---\n\n${body}\n`

describe("API keys", () => {
  it("never carry admin power or make more keys", async () => {
    const admin = site.user("admin", "owner")
    const key = await site.apiKey(admin)
    expect((await site.call("GET", "/api/write/days", { as: admin.token })).status).toBe(200)
    expect((await site.call("GET", "/api/write/days", { as: key })).status).toBe(403)
    expect((await site.call("POST", "/api/keys", { as: key, body: { name: "heir" } })).status).toBe(403)
    expect((await site.call("GET", "/api/chat/rooms", { as: key })).status).toBe(200)
  })

  it("hang up the sockets they opened when they're revoked", async () => {
    const u = site.user("editor", "someone")
    site.room("general")
    await site.apiKey(u)
    const [{ id }] = site.rows("SELECT id FROM api_keys")
    expect((await site.call("DELETE", `/api/keys/${id}`, { as: u.token })).status).toBe(200)
    expect(site.hungUp).toEqual([{ room: "general", tag: `key:${id}` }])
  })

  it("open no socket once revoked, even where the sign-in is still cached", async () => {
    const u = site.user("editor", "someone")
    site.room("general")
    const key = await site.apiKey(u)
    const connect = async () => (await site.call("GET", "/api/chat/live?room=general", {
      headers: { Upgrade: "websocket", Origin: "https://subsurfaces.net", "Sec-WebSocket-Protocol": `subsurfaces.chat, ${key}` },
    })).status
    expect(await connect()).toBe(200)
    // Revoked by another isolate: this one's cache isn't told.
    site.sql.exec("UPDATE api_keys SET revoked_at = '2026-01-01'")
    expect(await connect()).toBe(401)
  })
})

describe("bans", () => {
  it("name someone by username in any case, and stop every kind of write", async () => {
    const admin = site.user("admin", "owner"), spammer = site.user("editor", "Spam-Er")
    site.room("general")
    const res = await site.call("POST", "/api/chat/ban", { as: admin.token, body: { username: "@spam-er", type: "temporary", duration_hours: 24 } })
    expect(res.data).toMatchObject({ ok: true, user_id: spammer.id })
    expect(site.hungUp).toEqual([{ room: "general", tag: `user:${spammer.id}` }])
    for (const [method, path, body] of [
      ["POST", "/api/chat/messages", { room_id: "general", body: "hi" }],
      ["POST", "/api/edit", { slug: "wiki/x", base: "", content: "x" }],
      ["PUT", "/api/auth/profile", { bio: "x" }],
    ] as const) expect((await site.call(method, path, { as: spammer.token, body })).status, path).toBe(403)

    expect((await site.call("POST", "/api/chat/unban", { as: admin.token, body: { username: "spam-er" } })).status).toBe(200)
    expect((await site.call("POST", "/api/chat/messages", { as: spammer.token, body: { room_id: "general", body: "hi" } })).status).toBe(201)
  })

  it("refuse a name nobody has, a missing type and an endless temporary ban", async () => {
    const admin = site.user("admin", "owner")
    site.user("editor", "victim")
    const ban = async (body: object) => (await site.call("POST", "/api/chat/ban", { as: admin.token, body })).status
    expect(await ban({ username: "vict_m", type: "permanent" })).toBe(404) // not a wildcard
    expect(await ban({ username: "victim" })).toBe(400)
    expect(await ban({ username: "victim", type: "temporary" })).toBe(400)
  })

  it("for good take back everything said, bots' replies included, and tell the open rooms", async () => {
    const admin = site.user("admin", "owner"), bad = site.user("editor", "bad"), good = site.user("editor", "good")
    site.room("a"); site.room("b")
    site.message("m1", "a", bad.id, "bad")
    site.message("m2", "b", `bot:${bad.id}`, "Willow [Bot]")
    site.message("m3", "a", good.id, "good")
    site.sql.prepare("INSERT INTO reactions VALUES ('m3', ?, 'heart')").run(bad.id)
    site.sql.prepare("INSERT INTO reactions VALUES ('m1', ?, 'heart')").run(good.id)
    await site.call("POST", "/api/chat/ban", { as: admin.token, body: { user_id: bad.id, type: "permanent" } })
    expect(site.rows("SELECT id FROM messages")).toEqual([{ id: "m3" }])
    expect(site.rows("SELECT * FROM reactions")).toEqual([])
    expect(site.live.sort((x, y) => x.room.localeCompare(y.room))).toEqual([
      { room: "a", event: { type: "purge", ids: ["m1"], reactions: [{ message_id: "m3", emote: "heart" }] } },
      { room: "b", event: { type: "purge", ids: ["m2"], reactions: [] } },
    ])
    expect(bad.username).toBeNull()
  })
})

describe("bots", () => {
  it("speak under their own id, which nobody can edit", async () => {
    const caller = site.user("editor", "caller"), other = site.user("editor", "other")
    site.room("general")
    const cmd = await site.call("POST", "/api/chat/command", { as: caller.token, body: { room_id: "general", command: "quote", args: [] } })
    expect(cmd.status).toBe(200)
    const [row] = site.rows("SELECT id, user_id, username FROM messages")
    expect(row.user_id).toBe(`bot:${caller.id}`)
    expect((await site.call("PATCH", `/api/chat/messages/${row.id}`, { as: caller.token, body: { body: "words in its mouth" } })).status).toBe(403)
    // A new name for the caller is not a new name for the bot.
    await site.call("PUT", "/api/auth/profile", { as: caller.token, body: { username: "renamed" } })
    expect(site.rows("SELECT username FROM messages")).toEqual([{ username: row.username }])
    expect((await site.call("DELETE", `/api/chat/messages/${row.id}`, { as: other.token })).status).toBe(403)
    expect((await site.call("DELETE", `/api/chat/messages/${row.id}`, { as: caller.token })).status).toBe(200)
  })

  it("take no more than a message would", async () => {
    const u = site.user("editor", "caller")
    site.room("general"); site.room("old", 1)
    const cmd = async (body: object) => (await site.call("POST", "/api/chat/command", { as: u.token, body })).status
    expect(await cmd({ room_id: "general", command: "ask", args: ["willow", "x".repeat(2001)] })).toBe(400)
    expect(await cmd({ room_id: "general", command: "ask", args: "willow" })).toBe(400)
    expect(await cmd({ room_id: "general", command: "ask", args: [{}] })).toBe(400)
    expect(await cmd({ room_id: "old", command: "quote", args: [] })).toBe(404)
    expect(site.rows("SELECT * FROM messages")).toEqual([])
  })

  it("have their old rows moved by migration 0004, once", () => {
    site.message("m1", "a", "u1", "Willow [Bot]")
    site.message("m2", "a", "u1", "Referee Jere")
    site.message("m3", "a", "u1", "u-one")
    site.sql.exec(migration("0004_bot_rows.sql"))
    site.sql.exec(migration("0004_bot_rows.sql"))
    expect(site.rows("SELECT user_id FROM messages ORDER BY id").map((r) => r.user_id)).toEqual(["bot:u1", "bot:u1", "u1"])
  })
})

describe("the desk", () => {
  const put = (as: string, body: object) => site.call("PUT", `/api/write/day/${DAY}`, { as, body })
  const upload = (as: string, name: string, iso = DAY) => site.call("POST", `/api/write/media?iso=${iso}&name=${name}`, { as, body: PNG, type: "image/png" })
  const commit = (as: string, source: string, more: object = {}) => site.call("POST", "/api/write/commit", { as, body: { iso: DAY, source, baseSha: null, ...more } })

  it("won't save over a draft the writer hasn't seen", async () => {
    const { token } = site.user("admin", "owner")
    const first = await put(token, { source: note("one"), baseSha: null, seen: null })
    expect(first.status).toBe(200)
    await site.call("POST", "/api/write/jot", { as: token, body: { iso: DAY, text: "a jot" } })
    const stale = await put(token, { source: note("one, edited"), baseSha: null, seen: first.data.updated_at })
    expect(stale.status).toBe(409)
    expect(stale.data.draft.source).toContain("a jot")
    // Having seen it, they may; the one replaced goes to history.
    const over = await put(token, { source: note("mine"), baseSha: null, seen: stale.data.draft.updated_at, replace: true })
    expect(over.status).toBe(200)
    expect(site.rows("SELECT source FROM daily_revisions").some((r) => r.source.includes("a jot"))).toBe(true)
  })

  it("takes the location out of a photograph before keeping it", async () => {
    const { token } = site.user("admin", "owner")
    const located = Buffer.concat([PNG.subarray(0, 33), Buffer.from("0000000465584966", "hex"), Buffer.from("51.5"), Buffer.alloc(4), PNG.subarray(33)])
    const send = (body: Uint8Array) => site.call("POST", `/api/write/media?iso=${DAY}&name=walk.png`, { as: token, body, type: "image/png" })
    expect((await send(located)).status).toBe(200)
    expect(Buffer.from(site.media.get(`desk/${DAY}/daily-${DAY}-walk.png`)!)).toEqual(Buffer.from(PNG))
    expect((await send(located.subarray(0, 40))).status).toBe(415)
  })

  it("keeps every image of several dropped at once, under names of their own", async () => {
    const { token } = site.user("admin", "owner")
    const names = (await Promise.all([1, 2, 3].map(() => upload(token, "image.png")))).map((r) => r.data.name).sort()
    expect(names).toEqual([`daily-${DAY}-image-2.png`, `daily-${DAY}-image-3.png`, `daily-${DAY}-image.png`])
    const { data } = await site.call("GET", `/api/write/day/${DAY}`, { as: token })
    expect([...data.draft.media].sort()).toEqual(names)
    expect((await upload(token, "image.png", "2026-12-21")).data.name).toBe("daily-2026-12-21-image.png")
  })

  it("won't commit a note whose image was never uploaded", async () => {
    const { token } = site.user("admin", "owner")
    const res = await commit(token, note(`![[daily-${DAY}-gone.png]]`))
    expect(res.status).toBe(409)
    expect(res.data.error).toContain("gone.png")
    expect(site.repo.size).toBe(0)
  })

  it("publishes a note's images with it, but keeps an unpublished note's to itself", async () => {
    const { token } = site.user("admin", "owner")
    const { data: { name } } = await upload(token, "cat.png")
    site.repo.set("public/og/manifest.json", Buffer.from("[]\n"))
    const kept = await commit(token, note(`![[${name}]]`, false))
    expect(kept.data).toMatchObject({ images: [], held: [name] })
    expect([...site.repo.keys()].sort()).toEqual(["content/Daily/20-12-26.md", "public/og/manifest.json"])

    const shown = await commit(token, note(`![[${name}]]`), { baseSha: kept.data.sha, seen: kept.data.updated_at })
    expect(shown.data).toMatchObject({ images: [name], held: [] })
    expect(site.repo.get(`content/Media/${name}`)?.equals(Buffer.from(PNG))).toBe(true)
  })

  it("won't commit over a draft that changed somewhere else", async () => {
    const { token } = site.user("admin", "owner")
    await put(token, { source: note("theirs"), baseSha: null, seen: null })
    expect((await commit(token, note("mine"), { seen: "2020-01-01T00:00:00.000Z" })).status).toBe(409)
    expect(site.repo.size).toBe(0)
  })
})

describe("wiki edits", () => {
  // The Worker keeps the content index for its lifetime, so it's the same in every test.
  const index = JSON.stringify({ "wiki/about": { title: "About", contentPath: "Wiki/About.md" } })
  const edit = (as: string, body: object) => site.call("POST", "/api/edit", { as, body: { slug: "wiki/about", turnstileToken: "t", editSummary: "a fix", ...body } })
  beforeEach(() => {
    site.assets.set("/content-index.json", index)
    site.repo.set("content/Wiki/About.md", Buffer.from("line one\r\nline two\r\n"))
  })

  it("are refused, with the page as it is now, when it has changed since", async () => {
    const u = site.user("editor", "writer")
    const stale = await edit(u.token, { base: "line one\n", content: "line one, better\n" })
    expect(stale.status).toBe(409)
    expect(stale.data).toMatchObject({ conflict: true, current: "line one\r\nline two\r\n" })
    expect((await edit(u.token, { content: "x" })).status).toBe(400)
    expect(site.git.every((c) => c.method === "GET")).toBe(true)
  })

  it("name their writer in public, never the email", async () => {
    for (const u of [site.user("editor", "writer"), site.user("editor", null)]) {
      site.git.length = 0
      expect((await edit(u.token, { base: "line one\nline two\n", content: "new\n" })).status).toBe(200)
      const sent = JSON.stringify(site.git)
      expect(sent).toContain(u.username ?? u.id.slice(0, 8))
      expect(sent).not.toContain("private-")
      expect(sent).not.toContain(u.email.split("@")[0])
    }
  })
})

describe("assets", () => {
  it("only lets a music file that was served be cached", async () => {
    site.elsewhere(() => new Response("no", { status: 404 }))
    expect((await site.call("GET", "/api/music/audio/x.mp3")).headers.get("Cache-Control")).toBe("no-store")
    site.elsewhere(() => new Response("ok"))
    expect((await site.call("GET", "/api/music/audio/x.mp3")).headers.get("Cache-Control")).toContain("max-age=86400")
  })

  it("doesn't nest the app inside itself on a page with nothing prerendered", async () => {
    site.assets.set("/index.html", '<html><head><title>x</title></head><body><div id="root"></div></body></html>')
    site.assets.set("/content-index.json", "{}")
    const { data, headers } = await site.call("GET", "/nothing-here")
    expect(data.match(/<html/g)).toHaveLength(1)
    expect(headers.get("Content-Security-Policy")).toContain("form-action")
  })
})
