# Chat API: building a third-party client

The chat backend (`chat.subsurfaces.net`) is a REST API served by the Cloudflare Worker
(`src/worker/chat.ts`, `chatBot.ts`, `keys.ts`; route table in `src/worker/index.ts`). It works
independently of the web UI, so you can build your own frontend, bot or CLI against it. The same
host also answers on `subsurfaces.net` and `wiki.subsurfaces.net` (CORS is allow-listed to those origins).

## Authentication

Every chat endpoint below except `users/:username/mini` needs a bearer token. Two kinds are accepted:

```
Authorization: Bearer <supabase_access_token>     # a logged-in session JWT
Authorization: Bearer sk_<your_key>               # an API key
```

Create an API key in the chat UI (Settings, API Keys) or with `POST /api/keys` (below). Keys are
SHA-256 hashed at rest, shown in plaintext once, never expire, and are revoked softly
(`revoked_at`). Banned users get `403` on every write.

A key acts as its owner, but with **at most editor rights**: an admin's key can't use the admin
endpoints, and no key can create another key (`403`; sign in instead).

Write requests (POST/PUT/PATCH/DELETE under `/api`) are rate limited per user/IP (30 per minute at
the time of writing); expect `429` and back off.

## Rooms and messages

`room`/`room_id` is the room's `id` as returned by `GET /api/chat/rooms` (each room also has a `slug` and `name`).

```
GET    /api/chat/rooms                           { rooms: [{ id, name, slug, created_at, created_by }] }
GET    /api/chat/messages?room=<id>&before=<iso>&limit=<=100>
                                                 { messages: [...], has_more }   newest first
GET    /api/chat/messages/:id                    { message }
POST   /api/chat/messages                        { room_id, body, reply_to? }  -> 201 { ok: true }
PATCH  /api/chat/messages/:id                    { body }   edit your own message (sets edited_at)
DELETE /api/chat/messages/:id                    soft delete (own message, or any as admin)
GET    /api/chat/search?q=&room=&user=&before=&after=&limit=
GET    /api/chat/pins?room=<id>                  pinned messages (max 20)
POST   /api/chat/messages/:id/pin                admin
DELETE /api/chat/messages/:id/pin                admin
```

Message bodies are limited to 2000 characters. Message objects carry denormalised author identity
(`username`, `name_color`, `avatar_url`), a `profiles` summary, a `reply_to_message` snapshot and
grouped `reactions`. A bot's reply has the `user_id` `bot:<id of whoever called it>`: it can't be edited,
and only that person or an admin can delete it.

```bash
curl -X POST https://chat.subsurfaces.net/api/chat/messages \
  -H "Authorization: Bearer sk_your_key" -H "Content-Type: application/json" \
  -d '{"room_id": "<room id>", "body": "hello from the API"}'
```

Reply by adding `"reply_to": "<message_uuid>"`.

## Reactions

```
POST   /api/chat/reactions    { message_id, emote }   add (idempotent upsert, not a toggle)
DELETE /api/chat/reactions    { message_id, emote }   remove your own
```

Emote names and extensions are listed at `/emotes/index.json` (`[{ name, ext }]`).

## Users, GIFs, bots

```
GET    /api/chat/users/:username/mini    public, no auth: { username, avatar_url, role, bio, created_at, name_color }
GET    /api/chat/gif-search?q=           proxies Klipy (needs the server-side key)
POST   /api/chat/command                 { room_id, command, args[] }  persona bots
```

`/api/chat/command` runs the in-room persona bots (`debate`, `ask`/`chat`, `quote`, `yellowcard`,
`tape`, `bothelp`); it posts as the bot persona and enforces a per-room debate cooldown. `args` is a
list of strings, at most 2000 characters altogether (`400` otherwise); an unknown or archived room is `404`.

## API keys

```
POST   /api/keys          { name? }  -> { key: "sk_...", name }   (plaintext key returned once)
GET    /api/keys          your keys: id, name, created_at, last_used_at, revoked_at
DELETE /api/keys/:id      revoke
```

`/api/admin/api-keys` is an alias kept for history; despite the name it is not admin-gated.

## Chatter identity claiming (wiki feature)

`POST /api/chat/claim { wiki_slug }` links your account to a wiki chatter page whose `username`
frontmatter matches yours (`409` if already claimed by someone else).
`GET /api/users/:username/claim` and `GET /api/claims/by-slug/:slug` read a claim back. See
[`docs/wiki.md`](docs/wiki.md).

## Moderation (admin accounts only)

```
POST /api/chat/ban      { user_id | username, type: "temporary" | "permanent", duration_hours?, reason? }
                                                          -> { ok, user_id, ban_expires_at }
POST /api/chat/unban    { user_id | username }            -> { ok, user_id }
POST/PATCH /api/chat/rooms[/:id]   create a room / archive-unarchive one
```

A temporary ban needs `duration_hours` (up to 8760). A permanent ban hard-deletes the user's messages
(and the bot replies they called up) and reactions, and anonymises their profile. That removes the
username, so keep the `user_id` from the answer: it's the only way to unban them. Either kind closes
the user's live connections. These need an admin's session, not an API key.

In the chat itself: `/ban <username or id> [24h | 7d | permanent] [reason]` (24 hours if you don't
say) and `/unban <username or id>`.

## Realtime

Open a WebSocket per room (`src/worker/chatLive.ts`; the web client's side is `src/lib/chatLive.ts`).
The token, a session token or an `sk_` key, goes in the sub-protocol list, because a browser can't set
headers on a WebSocket and a token in the URL would end up in logs:

```js
const ws = new WebSocket(`wss://chat.subsurfaces.net/api/chat/live?room=${roomId}`, ["subsurfaces.chat", token])
```

The `Origin` header must be one of the site's own origins (`403` otherwise). A browser sends its own, so
a web client on another domain has to poll the REST API; a bot or CLI can set the header itself.

Each frame is one JSON event:

```
{ type: "message",  message }                          the full message object, author included
{ type: "edit",     id, body, edited_at }
{ type: "delete",   id }
{ type: "purge",    ids, reactions: [{ message_id, emote }] }   a banned user's messages and reactions are gone
{ type: "reaction", message_id, emote, user_id, op: "add" | "remove" }
{ type: "typing",   user_id, username, typing }
```

The only things to send are `{"type":"typing","typing":true|false}` (relayed at most twice a second) and
`{"type":"ping"}`, answered with `{"type":"pong"}`; send one every 30 seconds or so to keep the
connection open. Post messages through the REST API. The socket keeps no history, so after a reconnect
fetch the latest page again. Close code `4003` means access was withdrawn (a ban, or a revoked key).

## Notes

- `GET /api/chat/messages` is newest first: reverse before displaying.
- Errors are JSON `{ error }`; a Worker crash returns a 500 with a short `requestId` you can quote to the owner.
- There is no points/stonks balance on any endpoint (removed 2026-07).
