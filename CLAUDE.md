# digital-garden — Agent Reference

Quick-start for AI agents working on this codebase. Read this first, refer to `docs/` for objectives and status tracking.

---

## What This Is

Custom React 19 + Vite 6 SPA. A digital garden (notes, essays, collections) at `subsurfaces.net`, with wiki, chat, OS and music subdomains. Five shells, one codebase — see [Shells and rooms](#shells-and-rooms). Deployed as a Cloudflare Worker (not Pages — despite the name).

**Not Quartz, not Next.js, not Astro.** Fully custom.

---

## Commands

```bash
npm run dev          # prebuild + Vite HMR + nodemon watching content/ + wrangler dev on :8787 (scripts/dev.mjs)
npm run dev:os       # same stack, forced into the SUBSURFACES 95 shell
npm run build        # prebuild (via npm lifecycle) + tsc --noEmit + vite build → dist/
npm test             # script checks + Vitest/RTL interaction tests + OG/package invariants
npm run test:ui      # focused Vitest + React Testing Library component/hook suite
npm run lint         # ESLint — React Hooks rules only, zero warnings allowed
npm run typecheck:worker  # type-check the Cloudflare Worker entry point
npm run check        # npm test + lint + Worker typecheck + full build (what CI runs, .github/workflows/check.yml)
npm run prebuild     # content index rebuild
PROCESS_OG=true npm run prebuild  # + OG image generation (slow)
```

**Build note:** the `build` script is `tsc --noEmit && vite build` — it does NOT call `prebuild`
explicitly. Prebuild runs only via npm's `prebuild` lifecycle hook (fires before any script named
`build`). CF is safe because `wrangler.toml [build] command = "npm run build"`. Never run
`vite build` directly for a real build — it skips prebuild and ships a stale content index.

Dev dashboard: `/__dev` (dev mode only).

---

## Key Directories

| Path | What | Editable? |
|---|---|---|
| `content/` | Source markdown/MDX (Obsidian vault) | Yes |
| `content/Wiki/` | Wiki section content | Yes |
| `content/Media/` | Images, audio | Yes |
| `public/notes/`, `public/prerender/` | **Auto-generated** rendered notes | **NO** |
| `src/components/layout/` | AppShell, TerminalTitle, PhoneBar (the phone's one bottom bar), ThemePanel (Settings), QuickControls, BgCanvas | Yes |
| `src/features/ambience/` | The sky: seasonal flurries, Light follows the sun, live weather (`sky.ts` is the pure maths, tested by `scripts/test-sky.ts`) | Yes |
| `src/features/glorp/` | Glorp, the resident alien: one definition shared by the homepage avatar, the OS pet (Petri), GlorpPeek and the `glorp` command | Yes |
| `src/features/dock/` | The dock: one right-hand panel for the prompt, philchat and (garden, desktop) the turntable (replaced search, command palette, cheat sheet, the Ctrl+P window and SideChat). On desktop, opening the music player opens the dock's `music` tab and closing one closes the other (the store owns this: `setMusic` / `playerFollowsDock`). Dragging the player's header out of the dock floats it (`musicPlace: "float"`, the tab disappears); dropping it at the right edge docks it. Phones keep the floating player | Yes |
| `src/components/ui/` | Page + feature components, grouped: `chat/ wiki/ reader/ games/ shelves/ graph/ music/ overlays/ composer/` + small shared bits flat | Yes |
| `src/components/panel/` | PanelStack, PanelCard, usePanelClick | Yes |
| `src/features/boot/` | Reusable terminal/POST generators, playback, seed, rng, markdown and chatbot helpers (the old BootPage is retired) | Yes |
| `src/features/terminal/` | Shared terminal for `/terminal`, the dock prompt, OS Prompt and DOS mode. `commands.ts` is the one command registry; `siteCommands.ts` holds the page-acting ones (`only: ["dock", ...]`); rooms add theirs through `src/rooms` (`commands`) | Yes |
| `src/features/write/` | The owner's desk at `/write` (admin only): daily notes written in the browser. CodeMirror editor, frontmatter fields, the card drawn live (`card.ts`; satori runs in `card.worker.ts`, because it needs WebAssembly and the page CSP allows none), preview through the real pipeline (`livePipeline.ts`), drafts autosaved to D1 and committed to master in one commit by `src/worker/write.ts` | Yes |
| `src/features/os/` | SUBSURFACES 95 shell, window/store primitives, metadata-only lazy app registry and program implementations | Yes |
| `src/components/mdx/` | MDXProvider + registered components | Yes |
| `src/lib/` | Remark/rehype plugins | Yes |
| `src/styles/` | SCSS modules + global styles | Yes |
| `src/store/` | Zustand store (single flat store) | Yes |
| `src/router.tsx` | Hand-written route tree (not file-based) | Yes |
| `src/config/system-pages-meta.ts` | Pure system-page slug → title/layout/date metadata (safe for prebuild) | Yes |
| `src/config/system-pages.ts` | React component registry joined onto system-page metadata | Yes |
| `src/worker/` | Cloudflare Worker: `index.ts` route table + one module per area (`src/worker.ts` is a one-line re-export; `tsconfig.worker.json`) | Yes |
| `tests/` | The Worker, end to end through `worker.fetch`: `fakeWorker.ts` stands in for D1 (real SQLite, real migrations), R2, Supabase and GitHub. Runs with Vitest; add a case when a handler changes | Yes |
| `scripts/` | prebuild.ts, og-gen.ts, test-*.ts, dash.mjs (NOT type-checked by tsconfig) | Yes |
| `public/` | Static assets + generated manifests | Manifests are generated |
| `docs/` | Living docs; `docs/migrations/` (SQL), `docs/devlog/` (session logs), `docs/archive/` (shipped/superseded specs — reference only) | Yes |
| `scratch/` | Gitignored local scratch — one-off scripts, agent output | Yes (never committed) |

---

## How Content Works

1. Markdown/MDX files live in `content/` (the vault, the only source of truth)
2. `scripts/prebuild.ts` scans them and renders every note through **the one
   note pipeline** (`src/lib/note-pipeline.ts` → `renderNoteHtml`) to HTML
3. Components in notes (`<Query … />`, `<ConceptCard>`) become **island
   placeholders** — `<div data-island="Name" data-props='…'>` — via
   `src/lib/remark-islands.ts`. Props must be literals (strings, numbers,
   arrays/objects of literals); anything else is a build error shown in-page
4. Prebuild writes `public/notes/<slug>.json` ({frontmatter, html}) for the
   client and `public/prerender/<slug>.html` for the Worker's first paint
5. At runtime `NoteBody` fetches the note JSON (`src/lib/note-loader.ts`) and
   `NoteHtml` sets the HTML once, then hydrates only the islands with portals
6. **Never fetch or parse markdown at runtime** — notes ship as built HTML.
   (One exception, owner-only: the `/write` desk's preview runs the pipeline in
   the browser. The pipeline reads manifests and embedded notes through a
   **host** (`src/lib/pipeline-host.ts`): Node entry points import
   `pipeline-host-node.ts` (`src/lib/markdown.ts` does); with no host it throws.)
   There is no MDX-to-JS compile anymore (retired 2026-11-08: 295 of 328
   notes had no components, yet each was a 50–290 KB JS chunk)

**Excluded folders:** `private`, `templates`, `.obsidian`, `Misc`. `Daily` is opt-in: a daily note publishes only with `public: true` (the homepage logbook lists them via `<Query filter="folder=Daily" display="log">`).

**Daily notes (the logbook).** A public daily note holds only frontmatter (`title`, `date`, `description`, `tags`, `public: true`) and prose. Everything else is derived from the date:
- Write one in the browser at `/write` (today) or `/write/YYYY-MM-DD`; `jot [-t] <text>` in the dock prompt appends to today's draft. Or scaffold one with `npm run daily -- "a short title" [--tags=games,pdoom] [--date=YYYY-MM-DD] [--publish]` (`scripts/new-daily.ts`).
- Navigation is injected at build time (`withDailyChrome` in `src/lib/daily.ts`, called by `scripts/emit-prerender.ts`): `<DailyNav>` (previous / next, month calendar, almanac line) above the body and `<DailyThreads>` (other days sharing a tag) below. Never hand-write previous/next links in a daily note.
- Its OG card is a date-seeded drawing (`scripts/og-daily.ts`): seasonal wash + ink motif + almanac. The date picks the motif; the first tag in frontmatter order that appears in `TAG_MOTIFS` narrows it to a family (`games` → isometric/board, `math` → attractor/lattice/spiral, `ai`/`ml` → murmuration/network, `music` → ridgeline, `philosophy`/`writing` → prose, `meta` → terminal, `astro` → orrery, `photography` → rays, `doom` → lightning, `map` → cartography). Put project tags (`pdoom`, `neurons`…) last. Frontmatter can override: `og-motif: <name>` names the drawing outright and `og-almanac: classic` fixes the almanac to moon + sun arc + year ruler. Drawings are quietened under the title except the soft full-bleed ones (`field`, `cartography`, `attractor`). Each card also writes its text-free drawing to `public/og/art/<card>.jpg` (committed like the cards), shown at the top of the note by `<DailyNav>` and beside each entry in the homepage logbook. Preview every motif with `tsx scripts/og-daily.ts --out scratch/og-daily`. The drawing and card layout live in `src/lib/daily-art.ts` (pure, shared with the browser); the frontmatter round trip in `src/lib/daily-source.ts` (scaffolder, desk and Worker share it; `scripts/test-write.ts` checks every daily note round-trips byte for byte).
- Essays in `Writing/` with a header image get the taller framed "plate" card (1200×750, `plateLayout` in `scripts/og-card.ts`); `isPlateCard()` in `src/lib/og.ts` is shared with the Worker so `og:image:height` matches. An explicit `og-layout: split|bleed` opts out.

**The Desk** (the homepage's "On the desk"): `content/desk.md` is the source, a `**Label** · text` line per shelf plus an `updated:` date. `<Desk />` on a line of its own in any note becomes the desk's markdown before parsing (`expandDesk` in `src/lib/desk-source.ts`, called by `renderNoteHtml`), so it is in the first paint; an unreadable desk leaves the line, which the island step reports in red. Edit it in Obsidian, with `npm run desk -- reading "…"` (`publish` commits that file alone and pushes), or from the prompt: `desk` shows it to anyone, and the owner's `desk <shelf> <text>` / `desk note …` stage edits in the store (`deskDraft`) until `desk publish` commits them in one go through `PUT /api/desk` (`src/worker/desk.ts`, refuses with 409 if master's desk moved). Around it: `deskBlock` ends with `<Drawer />`, an island showing the day's old note (dated 90+ days back, or undated; `src/lib/drawer.ts`, seeded by the date, its height reserved in `base.scss` so the logbook doesn't jump), also `desk drawer [again]`; `desk haiku [again|keep]` finds a 5-7-5 in the shelves' own words (`src/lib/found-haiku.ts`; `keep` stages it as the desk's note); and the owner's `desk capture <title> [:: text]` plants a seedling, a new `content/Seedlings/<title>.md` with `growth: larval` and `private: true` (off the site, but readable in the public GitHub repo), through `POST /api/desk/capture` (never overwrites; `src/lib/seedling.ts`).

**Slug format:** `folder/note-name` (spaces → hyphens, case-insensitive at lookup).

---

## Routing

| Route | Component | Notes |
|---|---|---|
| `/__dev` | DevDashboard | Dev mode only |
| `/graph` | ConstellationPage (lazy) | Full screen graph view |
| `/tags` / `/tags/$tag` | TagPage | |
| `/folder` / `/folder/$` | FolderPage | |
| `/recent` | RecentPage | |
| `/submit` | WikiSubmitPage (lazy) | Wiki submission form |
| `/new` | WikiNewPage (lazy) | Create new wiki article |
| `/admin` | WikiAdminPage (lazy) | Admin dashboard |
| `/profile` / `/user/$` | WikiProfilePage (lazy) | User profiles |
| `/privacy` | PrivacyPage (lazy) | Privacy policy |
| `/edit/$` | WikiEditPage (lazy) | Edit wiki article |
| `/terminal` | TerminalPage (lazy) | Shared procedural terminal |
| `/write`, `/write/$date` | WritePage (lazy) | Owner's daily-note desk; admin only (API-enforced). Uses the site `DB` (D1) + `MEDIA` (R2) bindings; without them `/api/write` is a 503. Every save names the draft version it was typed over (`seen`); if the draft moved, the Worker answers 409 and the desk shows both. Uploads lose their metadata, location included, in `src/lib/image-privacy.ts` (avatars too); a file it can't read is refused. Images are named `daily-<date>-<name>`; an unpublished note commits its text only and its images stay in R2 |
| `/boot` | Redirect → `/terminal` | Compatibility URL for the retired BootPage |
| `$` (catch-all) | NoteRenderer / ChatPage | Renders note content or ChatPage if in ChatShell |

**System page slugs** have pure metadata in `src/config/system-pages-meta.ts` and matching lazy component entries in `src/config/system-pages.ts`: `graph`, `chess`, `hexo`, `sigil`, `bookshelf`, `movieshelf`, `music-library`, `arcade`, plus the smaller games/toys. `filament` is only a "has moved" notice (`FilamentMovedPage`): FILAMENT was extracted into its own project (`../filament`, planned `filament.subsurfaces.net`) on 2026-11-08. The key sets must stay identical; `npm test` checks parity.

**Background modes** (`BgCanvas.tsx`): `murmuration` (default), `graph`, `vectors`, `dots`, `terminal`, `chamber`, `isometric`, `orrery`, `lightning`, `attractor`, `cartography`, and the typographic `prose`, `sediment`, `palimpsest`, `rivers`, `cutup`, `concordance`, `teletype` — all user-selectable, ordered by `BG_MODES` in the store — plus page-scoped `chess`/`hexo`. Retired or renamed modes in a saved setting are mapped by `BG_MODE_RENAMES` (store). Dispatch is one `DRAW` table in `BgCanvas.tsx`. **The drawn mode is derived, never switched:** the store holds `bgEnabled` and `bgMode` (the reader's choice, always an `AmbientMode`), and `effectiveBgMode(state)` returns the page's own board while you're on it (rooms declare these: `backgrounds` in `src/rooms/index.ts`, e.g. `chess`, `hexo`, `sigil`/`collider` → `chamber`), else `bgMode`. BgCanvas draws `useStore(effectiveBgMode)`. Nothing sets the background on navigation; `lastBgMode`, `bgStyle` and `autoChamberRef` are gone (2026-12-08; a saved `bgStyle: "off"` migrates to `bgEnabled: false`). Background drawing functions are modularized in `src/lib/backgrounds/` with DPR clamped to 1.25 (1.5 on phones) and frame pacing capped at 60 FPS. Newer modes keep their own scratch state via `perState()` (`src/lib/backgrounds/scratch.ts`, reseeded when `state.epoch` bumps on resize) rather than adding `BgState` fields; the typographic modes take their words from `src/lib/backgrounds/corpus.ts` (the built note JSON, never blocking a frame) and set type with `src/lib/textlayout.ts` (off-DOM line breaking, also used by `src/lib/shrinkwrap.ts` to even the lines of epigraphs and pull quotes). SIGIL board generation lives in `src/lib/sigil.ts` (pure, tested by `scripts/test-sigil.ts`).

**Every ambient mode is config-driven** via `config.backgrounds.<mode>` (`src/config/site-defaults.ts`) — each `drawX(ctx, state, config)` reads its own block. The `\` **Settings** panel (`ThemePanel.tsx`) tunes backgrounds from a schema: `BG_CONTROLS` in `src/components/layout/bgControls.ts` maps each mode → its sliders, and the "Tune" disclosure edits whatever mode is live. **Adding a mode = draw fn + one `config.backgrounds` block + one `BG_CONTROLS` entry + `BG_MODES`/`BgMode`/`BG_META` in the store.** That checklist is **type-enforced**, not just documented (ROADMAP §28.12): `BackgroundsConfig` in `src/types/backgrounds.ts` is a mapped type over `Exclude<BgMode, "chess" | "hexo">` and `site-defaults.ts` `satisfies` it, so a mode without its config block fails `tsc` by name. `BgCanvas` state/config are fully typed (`BgState`, no `any`). Mode **labels** live once, in `BG_META` beside `BG_MODES` in the store — `ThemePanel` and the prompt's `bg` command both read it, so don't reintroduce a label `switch`. Global **`bgOpacity`** (persisted store key, Settings "Intensity") is folded into `readerTarget`, so every mode honours it for free via the existing `* readerAlpha` sites.

---

## Layout System

`classifyLayout()` in `src/lib/layout.ts` is the single source of truth for article/note/game classification:
1. `frontmatter.layout` explicit override → wins
2. `type` is `book`/`movie`/`chatter`/`philosopher` → article
3. Slug starts with `wiki/` → article
4. Slug starts with `writing/` → article
5. System page slug → layout supplied by `SYSTEM_PAGE_META`
6. Default → note

`NoteRenderer`, `usePanelClick`, and `<Query>` all call this helper. Prebuild passes explicit `layout` through the content index and synthesizes `system: true` entries for registered system pages that have no companion content note.

**Article layout:** 900px body, right margin column (TOC + sidenotes), WikiInfobox for chatter/philosopher. Justified text.

**Note layout:** Exploration mode. Hover previews, panel card stacking.

---

## Shells and rooms

**Rooms** (`src/rooms/index.ts`) are the systems beside the notes, each declared with `defineRoom({ id, title, note?, host?, dev?, shell?, overlays?, backgrounds?, commands?, windows? })`. A room with a `host` renders its `shell` on that subdomain (the shells live in their rooms: `ui/wiki/WikiShell`, `ui/chat/ChatShell`); `useShell()` and AppShell read the table, so a new subdomain is one entry there plus a Worker custom domain in `wrangler.toml` (and the origin in `ALLOWED_ORIGINS`). **Boundary:** core code (store, lib, hooks, config, layout, panel, reader, terminal, dock, ambience, glorp) never statically imports a room directory (`features/os`, `features/write`, `ui/games`, `ui/chat`, `ui/wiki`); ESLint `no-restricted-imports` enforces it (`eslint.config.mjs`; the one exception is the dock's philchat tab, a host). Go in through a loader in `src/rooms` or `lazy(() => import(...))`. A room's **`commands`** join the prompt's registry with help and completion declared in the table and `run` loaded on first use (the wiki's `edit`/`new`/`admin`, from `ui/wiki/commands.ts`); its **`windows`** are what other hosts may open (the OS desktop takes the wiki pages and the chat room through `roomWindows(id)`, props types intact). A room's **settings** live in its own small persisted store, not the garden's: `roomStore(id, defaults, clean)` in `src/rooms/roomStore.ts`, saved as `garden-room-<id>` (`ui/chat/chatPrefs.ts`, `ui/games/chessPrefs.ts`); moving a setting out lists its old key in `ROOM_LEGACY`, which the garden store hands over on load. What a hosted program may ask of its host (embedded, close, open) is `src/rooms/programHost.ts` (`ProgramHostProvider` / `useProgramHost`), shared by the OS, the games and the graph.

| Shell | Activates when | Has | Doesn't have |
|---|---|---|---|
| AppShell | `subsurfaces.net` | Everything: BgCanvas, music, panels, graph, QuickControls | — |
| WikiShell | `wiki.subsurfaces.net` or `VITE_WIKI_MODE=true` | ThemePanel, WikiSearchBox, LinkPreview, breadcrumb, dock (prompt + philchat) | Music, panels, graph |
| ChatShell | `chat.subsurfaces.net` or `VITE_CHAT_MODE=true` | **Cold storage (2026-11-08):** just the bare room (ChatPage), for the dock's pop-out. The old chat site is at git tag `cold-storage/chat-shell` | Everything else: philchat lives in the dock |
| OSShell | `os.subsurfaces.net` or `VITE_OS_MODE=true` | Finite POST/logon, windowed personal-machine desktop, shared terminal/programs | Main-site panel stack/navigation |
| MusicShell | `music.subsurfaces.net` or `VITE_MUSIC_MODE=true` | The turntable alone (`<MusicPlayer standalone />`), opened by the player's "its own window" button with `?track=<slug>&t=<s>&play=1`; it outlives the garden tab, which PiP can't | Everything else |

Detection: `useShell()` / `currentShell()` in `src/hooks/useShell.ts` return `"main"` or a host room's id, from the rooms table (host, `VITE_*_MODE`, or in dev `?shell=<id>`, which is what `roomUrl()` opens locally). `useIsWiki()` is a thin wrapper. AppShell calls all hooks first (React rules), then renders the room's shell if there is one.

**`VITE_WIKI_MODE`** / **`VITE_CHAT_MODE`** / **`VITE_OS_MODE`** / **`VITE_MUSIC_MODE`** — for local dev testing. Must NEVER be set in CF build env.

---

## Deployment

- **Platform:** Cloudflare Workers (not Pages, despite project name)
- **Trigger:** Push to `master` → CF auto-build
- **Build output:** `dist/`
- **SPA routing:** `wrangler.toml` `[assets]` block (`not_found_handling = "single-page-application"`, `run_worker_first = true`)
- **Custom domains:** `subsurfaces.net`, `www.subsurfaces.net`, `wiki.subsurfaces.net`, `chat.subsurfaces.net`, `os.subsurfaces.net`, `music.subsurfaces.net` (Worker custom domains)
- **Worker/API:** `src/worker/index.ts` — one Cloudflare Worker serves API routes, static assets, and per-route OG/meta injection. Excluded from the Vite SPA build and `tsconfig.json`; compiled by Wrangler/CF and type-checked via `tsconfig.worker.json`.

### Worker architecture (src/worker/)

`index.ts` is a declarative dispatcher: each route in the table declares `method`, `pattern`, and `auth` (`"user"` | `"admin"` | none). The dispatcher owns the cross-cutting layer — handlers never reimplement it:

- **Auth:** resolved once per request (`verifyAuth`, cached in-isolate ~60s per bearer token); handlers receive the user via `ctx.auth`. Call `invalidateAuthCache(userId)` after profile mutations.
- **Error boundary:** a thrown handler becomes a logged JSON 500 with a short `requestId` (correlate user reports with `wrangler tail`).
- **Handler helpers (`lib.ts`):** `readJson<T>(request)` (returns a 400 `Response` on malformed bodies — `if (body instanceof Response) return body`), `isUuid()` before interpolating any client-supplied id into a PostgREST filter, `verifyTurnstile()` (fails closed). Wiki PRs go through `openPullRequest()` in `wiki.ts`, which deletes its branch on failure; `/api/edit` resolves the file via the content index's `contentPath` (GitHub paths are case-sensitive).
- **CORS + security headers:** applied to every `/api` response by `applyApiHeaders` (origin allowlist in `lib.ts`). Handlers return plain `jsonResponse(...)`.
- **Rate limiting:** write methods are limited per user/IP via the `WRITE_LIMITER` binding (wrangler.toml); absent binding = no-op (dev).
- **Background work:** anything after the response (identity propagation, bookkeeping) MUST go through `ctx.waitUntil(...)` or the runtime may cancel it.
- **Upstream failures:** use `upstreamError(label, res, clientMsg)` — logs status + body snippet, returns a safe error. Never swallow upstream detail (failure must be visible — design law).

Handler signature: `(ctx: RouteCtx) => Promise<Response>` where `RouteCtx = { request, env, url, match, auth, waitUntil }`.

**Where data lives (docs/backend.md):** Supabase keeps **auth and `profiles`** only. Everything else is Cloudflare: the D1 database `subsurfaces` (binding `DB`, `siteDb(env)` in `lib.ts`; schema in `docs/migrations/d1/`, applied with `npx wrangler d1 migrations apply subsurfaces --remote`) holds the desk, wiki bookkeeping (`page_locks`, `edit_log`, `chatter_claims`), `bookmarks`, `api_keys`, `os_restores` and chat (`rooms`, `messages`, `reactions`). The private R2 bucket `subsurfaces-media` (binding `MEDIA`) holds desk images (`desk/`, admin-only) and avatars (`avatars/`, served by `GET /api/avatar/<id>.<ext>`; `isAvatarUrl()` is the only accepted `avatar_url` shape).

**Live chat is a Durable Object per room** (`ChatRoom` in `src/worker/chatLive.ts`, binding `CHAT_ROOMS`): it holds hibernating WebSockets and stores nothing. Handlers write D1, then `broadcastToRoom()` / `broadcastMessage()` (`message`, `edit`, `delete`, `reaction` events); clients send only `typing`. The socket is `/api/chat/live?room=`, routed *before* the dispatcher (a 101 can't be re-wrapped by `applyApiHeaders`), authenticated by the access token in the sub-protocol list and an Origin check. The client side is `src/lib/chatLive.ts` (one shared socket per room, backoff reconnect, a `reconnected` event that refetches). **Chat identity is denormalized:** `messages` carries `username`/`name_color`/`avatar_url`, written at send time and rewritten by `propagateIdentityChange()`; broadcasts are self-describing, so clients never re-fetch to enrich them.

---

## Gotchas (read these)

1. **Rendered notes are generated, never edited.** `public/notes/` and `public/prerender/` are wiped and rewritten every prebuild, and gitignored (the old `src/content/` MDX copies are gone; they were once tracked, which made 167 derived files look like source — ROADMAP §28.14). Same policy for every prebuild-generated manifest in `public/`; the only committed exceptions are `public/music.json` (written by `npm run sync:music`) and `public/og/` (see #20).
2. **`usePanelClick`** intercepts all internal link clicks at capture phase. Hash-only links (`#heading`) are skipped. `shell !== "main"` bail-out — wiki/chat/os let all links navigate normally.
3. **`BgCanvas` is z-index 0.** All containers must be `background: transparent`. Global bg color on `body` only.
4. **Notes are build-time HTML.** New or edited content needs a prebuild (`npm run dev` watches `content/`). A note component must be in BOTH `mdxComponents` (MDXProvider.tsx, the React registry islands hydrate from) and `ISLAND_NAMES` (`src/components/mdx/island-names.ts`, pure data the build validates against); `scripts/test-islands.ts` enforces parity and that every published note renders with zero build errors.
5. **`src/worker/` is NOT in the Vite SPA build.** Excluded from `tsconfig.json`; compiled by Wrangler/CF. VS Code errors against it are ignorable — type-check it with `npm run typecheck:worker`.
6. **System pages use a paired registry.** Add pure title/layout/date metadata in `src/config/system-pages-meta.ts` and the matching lazy React component in `src/config/system-pages.ts`; `scripts/test-layout.ts` enforces key parity. Add content-driven layout rules only in `src/lib/layout.ts`'s `classifyLayout()`.
7. **Sidenote footnotes: one plugin.** `remark-sidenotes.ts` (in the one note pipeline) converts footnote identifiers to sequential Roman numerals for display (the `[^bateson]`-style identifier is just an internal key, never shown to readers), and inserts the checkbox/label/aside triplet as siblings of the nearest *block* ancestor rather than inline — an `<aside>` can't legally nest inside a `<p>`/heading, and letting the HTML parser hoist it out breaks the CSS `:checked + label + aside` sibling chain the narrow-viewport toggle depends on. (`rehype-sidenotes-runtime.ts`, a second implementation, was removed.) LinkPreview shows a slice of the same built note JSON (`loadNote`), so it renders sidenotes and maths exactly as the reader does.
8. **Case sensitivity:** Routes are case-insensitive at runtime. CF is case-sensitive for static assets — keep media filenames consistent. This bit us for real once: `og:image` was built from the *request* casing, so `/Abbas` got a working card and `/abbas` a 404 (ROADMAP §28.16). Any static path derived from a slug must go through a single canonical casing — `ogCardName()` in `src/lib/slug.ts` is the pattern (lowercase, shared by both generators, the Worker, and the guard).
9. **Graph route** exists as both a dedicated route AND a NoteRenderer system page. Dedicated route wins via router specificity.
10. **MDX content files use JSX syntax for inline HTML.** Use `className` not `class`, `htmlFor` not `for`, etc. in any raw HTML inside `.md`/`.mdx` files — they are parsed as MDX (`remark-mdx`), and `remark-islands` turns lowercase JSX into plain HTML elements.
11. **`remark-telescopic` wikilinks must be slugified.** The telescopic plugin processes its own wikilink syntax independently of `remark-wikilinks` — any wikilink href must be lowercased with spaces→hyphens manually (no slug-map access at build time).
12. **`music:` links are handled in `NoteBody` only, and resolved by `src/lib/musicLink.ts`.** `music:Eden` plays, `music:Eden@1:32` starts there. `findTrack` tries the title, then the slug, then the title without its bracketed part if only one track has it; a link to a missing track is styled as one (`.music-missing`), and `scripts/test-images-music.ts` lists them. `usePanelClick` deliberately bails on `music:` (it used to duplicate this).
12a. **Photographs are resized by the build.** `content/Media` holds full-size originals and stays the source of truth; `scripts/images.ts` publishes each JPEG/PNG/WebP at its own address capped at 2560px (upright, metadata stripped) plus WebP copies in `/content/Media/_sized/` (cached in `node_modules/.cache/garden-images`). Notes get their `srcset` from `rehype-image-paths`; a component showing a media image spreads `sizedImage(src, sizes)` from `src/lib/images.ts` instead of a bare `src`. `image-dimensions.json` holds the served size, not the original's.
12b. **Music is SoundCloud-driven, NOT note-driven.** `public/music.json` is the committed source of truth, written by `npm run sync:music` (SoundCloud → R2). `prebuild` does NOT generate it (only seeds `[]` if missing). Audio/covers live in the `subsurfaces-music` R2 bucket. See `docs/music-workflow.md`. Per-track `content/Music/*.md` notes are now optional liner notes only. A track that isn't on SoundCloud goes in with `npm run sync:music -- --add=<file> --title=…` and later syncs keep it. Each track has a `bpm` (`npm run music:tempo`; one typed by hand is never overwritten).
13. **`BgCanvas` on phones (`≤800px`) draws into a virtual viewport** `1/PHONE_SCALE` times the screen (state `w`/`h`/`scale`; the cursor is divided by `scale`), so every mode keeps desktop proportions with no per-mode code, at 30 FPS. (Until 2026-11-09 it rendered nothing on phones.) The `≤800px` check goes through the shared **`isPhoneViewport()` / `usePhoneViewport()`** (`src/config/breakpoints.ts` `PHONE_BREAKPOINT`) — never hardcode `innerWidth <= 800` or a bare `max-width: 800px` again. `usePhoneViewport()` is the ONLY React phone check (matchMedia + `useSyncExternalStore`, so it re-renders on boundary crossings rather than every resize pixel); AppShell and the retired BootPage each used to hand-roll their own. In SCSS the mirrors are **`$bp-phone` / `$bp-panel-narrow` / `$article-narrow` in `src/styles/_breakpoints.scss`** — not tokens.scss — and `vite.config.ts` auto-injects that partial into **every** `.scss` file, so the variables are already in scope in any `.module.scss` with no import. Two rules: `_breakpoints.scss` must never emit CSS (it is injected ~80 times), and a partial pulled in transitively via `@use` does NOT receive the injection, so it must `@use "./breakpoints" as *;` itself. (ROADMAP §28.4) `breakpoints.ts`'s header holds the container-query-vs-viewport-`@media` ownership rule (ROADMAP §18).
14. **`content-index.json` is fetched in `AppShell` `useEffect`, not `main.tsx`.** Deferred post-render to avoid blocking first paint. Do not move it back to startup.
15. **Slug semantics live in `src/lib/slug.ts` — never reimplement.** `normalizeSlug` / `slugifyPath` / `slugFromPathname` / `buildSlugResolver` are shared by the SPA, the Worker (`src/worker/meta.ts`), and `scripts/prebuild.ts`. Any new slug handling imports from there.
16. **User settings persist via `zustand/persist`** under one localStorage key `garden-settings` (see `PERSISTED_KEYS` in `src/store/index.ts`). Do not add ad-hoc `localStorage.setItem` calls for store state — add the key to `PERSISTED_KEYS` instead. Legacy per-key reads seed initial state for pre-migration users.
17. **Content policy is enforced in prebuild's `scan()`:** `private: true` frontmatter excludes a note or a photo album entirely (no index entry, no raw copy in `public/content/`), **but only from the site: this repo is public, so the file itself is readable on GitHub**. Images only an unpublished daily note uses are left out too. A note that fails to render fails the build in CI; `draft: true` keeps it rendered but out of RSS + sitemap. `public/content/*.md` raw copies are load-bearing (WikiEditPage and terminal document commands fetch them; LinkPreview no longer does) — don't remove.
18. **Stonks was removed (2026-07).** No `stonk_*` tables, endpoints, or UI. If reviving points/economy, start from `docs/archive/specs/2026-03-15-stonks-phase2-design.md` as history, not from dead code.
19. **Client API calls go through `src/lib/api.ts` — do not hand-roll `fetch`.** `apiGet`/`apiPost`/`apiPut`/`apiPatch`/`apiDelete` set `Authorization: Bearer <token>` and `Content-Type`, and **throw `ApiError` on a non-2xx status OR a 2xx body containing `error`** — matching the `if (!res.ok || data.error)` check ~40 call sites used to write by hand (7 of which forgot it, so failures flowed onward as data). Catch with `apiErrorMessage(e, fallback)` to surface the server's own message. `FormData`/`Blob`/`File` bodies are passed through untouched and get no automatic `Content-Type` — JSON-stringifying a `File` silently yields `"{}"`. Two deliberate raw-`fetch` exceptions, both commented: `/api/chess/gif` (returns a blob) and `WikiEditPage`'s raw-markdown fetch (not JSON, and it sniffs content-type to detect an SPA fallback). (ROADMAP §28.15)
20. **OG cards are COMMITTED artifacts, lowercase, and guarded.** CF never sets `PROCESS_OG`, so a card exists in production if and only if it is in git. `public/og/` was once gitignored *and* force-added past that rule, so every newly generated card was silently dropped. `scripts/test-og.ts` (in `npm test`) now fails if the ignore rule returns or a card on disk is untracked, and warns if a published note has no card. Filenames come from `ogCardName()` — always lowercase. (ROADMAP §28.1 / §28.16)
21. **HTML-escaping and frontmatter-stripping have one home each.** `src/lib/escape.ts` (`escapeHtml` for text, `escapeAttr` for attribute values) replaced four near-identical escapers with three different coverage sets across the remark plugins and the Worker. `src/lib/frontmatter.ts` (`stripFrontmatter`) replaced two copies, one of which used an unanchored regex that stopped at the first `---` *anywhere* — including inside a YAML value, eating the top of the note body. Both modules must stay dependency-free: prebuild, the Worker, and the browser all import them. (ROADMAP §28.7/§28.9)
22. **Math is statically rendered with KaTeX.** Use `$...$` for inline math and `$$...$$` for display math. `remark-math` and `rehype-katex` are wired into both the MDX build and the standalone runtime renderer; the wiki editor lazy-loads the same pair for preview. `src/styles/math.scss` compiles KaTeX's base styles with WOFF2 fonts only and then applies the site's layout rules. KaTeX supports mathematical LaTeX, not arbitrary document commands; malformed or unsupported expressions emit a build message and remain as a visible red error fallback instead of disappearing. Escape a literal currency sign as `\$` when another dollar sign appears later in the same paragraph, so the pair cannot be read as inline math. `scripts/test-math.ts` guards inline, display, accessible MathML, visible errors, and unmatched-currency behavior.
23. **Client authentication has one owner.** `AuthProvider` wraps all shells in `main.tsx`; `useAuth()` only consumes that context. Never create another Supabase auth listener in a component or mount a second provider inside a shell. This keeps session/profile bootstrap singular across garden, wiki, chat, terminal and OS windows. **Supabase loads on demand** (`src/lib/supabase.ts`: `loadSupabase()`, `supabaseNow()`, `whenSupabase()`): eagerly on wiki/OS or when `authHint()` sees a stored session, otherwise only when something asks (login, the chat tab). Never import `@supabase/supabase-js` at runtime outside that module; anonymous garden readers must not download it.
24. **OS desktop chrome may import `appRegistry.tsx`, not `apps.tsx`.** The registry is metadata plus `lazy()` loaders; `apps.tsx` is the large built-in implementation chunk, and heavyweight terminal/wiki/chat/Solitaire surfaces have their own nested boundaries. Keep app code behind that line, wrap every window in `ProgramBoundary`, and add behavior coverage to `osInteractions.test.tsx`.
25. **Every bar/menu action is also a prompt command.** QuickControls, the phone's PhoneBar and Settings are shortcuts onto the registry in `src/features/terminal/commands.ts` (+ `siteCommands.ts`), which the dock's prompt completes with Tab. Add a new user-facing action as a command first; `scripts/test-terminal.ts` checks registry/help/completion parity and that site commands never reach the OS.

26. **The turntable is physical; keep it that way.** `src/lib/scratchEngine.ts` is the platter: one AudioWorklet per AudioContext (`public/scratch-processor.js`, must stay in `public/`) that holds the decoded track and plays it at any signed speed. Scratching, spin-down on pause and spin-up on play all `engage()` it; a newer engagement supersedes an older one and keeps the platter's position. It only acts once the track is decoded (`platterReady`, after the player has been open); otherwise play/pause are plain. Speed is the `<audio>` element's `playbackRate` with `preservesPitch = false` (pitch fader × 33/45, `setPlatterRate` keeps the worklet in step). The chain in `MusicContext`: mixBus → HPF → LPF → (EQ bands, bypassable) → fxBus → analyser → master, with reverb as a send that is only wired while it's up and the dust loop straight into the master while playing. **The beat** lives in `src/lib/musicSignal.ts` (a 150 Hz low-passed, unsmoothed analyser; `samplePulse(now)` is cached per frame): the background reads it as `state.pulse` (brightens every mode, murmuration surges; Settings "Moves to the music" / `bg beat`), glorp dances to it (`GlorpFace beat`). Read the music from outside React through that module, never by subscribing to `useMusic()` in a hot path. The record has three faces (`recordFace`, `RECORD_FACES` in the store; Settings "Record" / `record`): geometry, drawing and tone arm in `src/components/ui/music/record.ts`, the bands they're drawn from in `src/lib/grooves.ts`. On `score` one CSS turn is four bars and the spin is kept in step with the audio clock, so never give `.disc` another animation. The brand marks in `ui/music/brand/` are copies from the m0rvidd project: never redraw them; synthesised sounds are `vinylSounds.ts`; the deck strip is `DeckStrip.tsx`, and each of its controls is a prompt command (`pitch`, `rpm`, `fx`, `dust`).

---

## Adding Things

| Task | Where |
|---|---|
| New note | Drop `.md`/`.mdx` in `content/`, add `title` frontmatter, rebuild |
| New system page | Add matching metadata + component entries to `src/config/system-pages-meta.ts` and `src/config/system-pages.ts` |
| New floating UI | `position: fixed` inside AppShell, correct z-index, no transform on parent |
| New frontmatter field | `NoteMeta` in `prebuild.ts` + `NoteMetadata` in `src/types/content.ts` |
| Key hint in a note that differs on phones | `<span className="on-desktop">press `M`</span><span className="on-touch">♫ in the bottom bar</span>` (CSS-only, `base.scss`; touch = `(hover: none), (pointer: coarse)`) |
| New note component | Add to `mdxComponents` in `src/components/mdx/MDXProvider.tsx` AND to `ISLAND_NAMES` in `src/components/mdx/island-names.ts` (props must be literals) |
| New remark/rehype plugin | Add to `vite.config.ts` plugin array in correct order |
| New wiki submit field | Update `WikiSubmitPage.tsx` form + `src/worker/wiki.ts` submit formatter (user text must go through `yamlStr()`) |
| New API endpoint | Handler `(ctx: RouteCtx) => Response` in the right `src/worker/*.ts` module + one row in the route table in `src/worker/index.ts` (declare `auth` there) |
| Calling an API from the client | `apiGet`/`apiPost`/… from `src/lib/api.ts` — never a hand-rolled `fetch` (gotcha #19) |
| New persisted user setting | Add to store + `PERSISTED_KEYS` in `src/store/index.ts` |
| New DB schema change | Next numbered file in `docs/migrations/d1/`, then `npx wrangler d1 migrations apply subsurfaces --remote` (and `--local` for dev). Only `profiles` changes go to Supabase (SQL Editor) |
| New music track | Upload to SoundCloud, run `npm run sync:music`, commit `public/music.json` (see `docs/music-workflow.md`) |

---

## Style Tokens (don't change without understanding the cascade)

```scss
--color-bg: #0a0a0a            // OLED dark
--color-bg-surface: #1a1a1f
--color-text: #e0e0e0
--color-accent-base: #427ab4   // User-configurable, ROYGBIV cycle, localStorage
--font-header: "Playfair Display", serif
--font-body: "IBM Plex Sans", sans-serif
--font-code: "IBM Plex Mono", monospace
--main-width: 750px
--card-width: 512px
```

SCSS files: `tokens.scss` → `base.scss` → `global.scss` (imports all others). No circular imports.

---

## Zustand Store (single flat store)

Key slices: `theme`, `accentBase`, `bgEnabled` + `bgMode` (drawn mode derived, see Background modes), `panelStack`, `routeSlug`, `activeGraphSlug`, `activeLayout`, `contentIndex`, `sessionOverrides`, overlay toggles (`dock` = `"prompt" | "chat" | "music" | null`, `isGraphOpen`, `isThemePanelOpen`), and music as one state: `music` = `"closed" | "bar" | "player"`, `musicPlace` = `"dock" | "float"` (persisted, with `musicFloatPos`), `isMusicPopped` (PiP).

**`activeGraphSlug` is derived, never set:** the newest panel card's slug, else `routeSlug`. `routeSlug` is set in one place, a `router.subscribe("onResolved")` in `src/router.tsx`; a route change also retires the panel cards. The stack actions re-derive it. The dock pushes the page over via the `--dock-width` CSS variable (set by `Dock.tsx`, read by the shells, QuickControls and Settings).

---

## Note Pipeline Order (src/lib/note-pipeline.ts)

**Parse:** remark-parse → remark-mdx → frontmatter → **islands**
**Remark:** gfm → math → wikilinks → telescopic → callouts → sidenotes
**Rehype:** slug → raw → KaTeX → imagePaths → linkClasses

`remark-islands` runs first, so every later plugin sees ordinary nodes.
Sidenotes are built at the remark stage from mdast footnote nodes (gotcha #7).
