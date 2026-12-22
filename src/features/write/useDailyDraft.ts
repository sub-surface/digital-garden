/**
 * One day's note at the desk: where it comes from, autosave, the offline
 * buffer, conflicts (with another tab or device, and with master), and commit.
 *
 * Opening a day picks the newest of: this browser's unsynced buffer, the
 * server draft, the note on master, a fresh scaffold. Every change is buffered
 * in localStorage at once (a draft buffer, not store state: gotcha #16 is
 * about settings) and sent to the server a moment after typing pauses. The
 * buffer is cleared once the server has the same text.
 *
 * Every save names the version of the server's draft it was written over
 * (`seen`, the draft's updated_at). If the draft has moved since, the server
 * refuses and nothing more is sent until it's settled: text that was only added
 * to the end (a `jot`) is folded in, anything else is put to the writer.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { ApiError, apiDelete, apiGet, apiPost, apiPut } from "@/lib/api"
import { parseDaily, scaffoldDaily, serializeDaily, type DailyDoc } from "@/lib/daily-source"
import { addedToEnd } from "./desk"

/** An image waiting in the desk's private storage; `url` is a local object URL ("" until fetched). */
export interface DraftMedia { name: string; url: string }
interface RepoNote { source: string; sha: string }
interface DraftRow {
  iso: string
  source: string
  base_sha: string | null
  media: string[]
  updated_at: string
  committed_at: string | null
  committed_sha: string | null
}
interface DayPayload { iso: string; slug: string; draft: DraftRow | null; repo: RepoNote | null }

export type SaveState = "loading" | "saved" | "dirty" | "saving" | "offline" | "error" | "conflict"

const PAUSE_MS = 1500
const MIN_GAP_MS = 3500
const RETRY_MS = 15_000

const bufferKey = (iso: string) => `write:buffer:${iso}`
interface Buffer { source: string; at: number; baseSha: string | null; seen?: string | null }
function readBuffer(iso: string): Buffer | null {
  try {
    const raw = localStorage.getItem(bufferKey(iso))
    return raw ? (JSON.parse(raw) as Buffer) : null
  } catch { return null }
}
function writeBuffer(iso: string, b: Buffer) {
  try { localStorage.setItem(bufferKey(iso), JSON.stringify(b)) } catch { /* private mode: the server copy still saves */ }
}
function clearBuffer(iso: string) {
  try { localStorage.removeItem(bufferKey(iso)) } catch { /* nothing to clear */ }
}

/** Two versions of the note, and which argument it is: with master's copy (found
 * on load or at commit), or with the draft as another tab or device left it. */
export type Conflict =
  | { reason: "load" | "commit"; repo: RepoNote | null }
  | { reason: "draft"; draft: DraftRow }

/** Why a commit wasn't attempted. Its message is for the writer. */
export class CommitStopped extends Error {}

/** One day's standing with the server. A new one per load, so a save still in
 * flight when the day changes settles its own day's account and no other's. */
interface Version {
  /** updated_at of the server draft this text is written over (null: there was none). */
  at: string | null
  /** False until the server's draft has been seen, and while a conflict with it stands. */
  maySave: boolean
  /** The writer chose this text over the server's: keep the server's in history. */
  replacing: boolean
}

export function useDailyDraft(iso: string, token: string | null) {
  const [doc, setDoc] = useState<DailyDoc | null>(null)
  /** The file text formatting is preserved from (see serializeDaily). */
  const template = useRef<string | undefined>(undefined)
  const [baseSha, setBaseSha] = useState<string | null>(null)
  const [repo, setRepo] = useState<RepoNote | null>(null)
  const [media, setMedia] = useState<DraftMedia[]>([])
  const [state, setState] = useState<SaveState>("loading")
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [committedAt, setCommittedAt] = useState<string | null>(null)
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  const source = useMemo(() => (doc ? serializeDaily(doc, template.current) : ""), [doc])

  // What the server holds, and the latest of everything, for timers and cleanups.
  const sent = useRef<{ source: string; baseSha: string | null }>({ source: "", baseSha: null })
  const live = useRef({ iso, source, baseSha, token })
  useLayoutEffect(() => { live.current = { iso, source, baseSha, token } })
  /** The day whose text is loaded (null while loading): saves only ever go to it. */
  const loadedFor = useRef<string | null>(null)
  const version = useRef<Version>({ at: null, maySave: false, replacing: false })
  /** The save under way: the next one waits for it, or it would name a version already replaced. */
  const inFlight = useRef<Promise<void> | null>(null)
  const lastPut = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Asks the server again for a day that couldn't be read; null once it has been. */
  const retryLoad = useRef<(() => void) | null>(null)

  const opts = useCallback(() => ({ token: live.current.token }), [])

  /** The server's draft isn't the one this text was written over. Fold in what
   * was only added to the end; otherwise stop saving and ask. */
  const meetDraft = useCallback((day: string, v: Version, draft: DraftRow) => {
    const extra = sent.current.source ? addedToEnd(sent.current.source, draft.source, day) : null
    if (extra === null) {
      v.maySave = false
      setConflict({ reason: "draft", draft })
      setState("conflict")
      return
    }
    v.at = draft.updated_at
    sent.current = { source: draft.source, baseSha: draft.base_sha }
    setDoc((d) => (d ? { ...d, body: d.body.trimEnd() + extra } : d))
    setNotice("Added what was jotted from somewhere else.")
    setState("dirty")
  }, [])

  // ── load ──
  // On whether there's a token, not which: Supabase renews it every hour or so,
  // and reloading then would take the cursor and the undo history with it.
  const hasToken = Boolean(token)
  useEffect(() => {
    if (!hasToken) return
    let cancelled = false
    let retry: ReturnType<typeof setTimeout> | null = null
    const day = iso
    const v: Version = { at: null, maySave: false, replacing: false }
    version.current = v
    loadedFor.current = null
    setState("loading")
    setDoc(null)
    setConflict(null)
    setNotice(null)
    setError(null)

    const show = (text: string, base: string | null) => {
      template.current = text
      setBaseSha(base)
      setDoc(parseDaily(text, day))
      loadedFor.current = day
    }

    const opened = ({ draft, repo }: DayPayload) => {
      retryLoad.current = null
      setError(null)
      setRepo(repo)
      setMedia((had) => (draft?.media ?? []).map((name) => had.find((m) => m.name === name) ?? { name, url: "" }))
      setCommittedAt(draft?.committed_at ?? null)
      setSavedAt(draft?.source ? Date.parse(draft.updated_at) : null)

      const theirs = draft?.source ? draft : null
      const start = theirs?.source ?? repo?.source ?? serializeDaily(scaffoldDaily(day))
      const base = theirs ? theirs.base_sha : repo?.sha ?? null
      // Without a draft there's nothing to save until the note is touched.
      sent.current = { source: start, baseSha: base }
      v.at = draft?.updated_at ?? null

      // Text only this browser has: what's on screen already, if the first try failed.
      const onScreen = loadedFor.current === day ? live.current.source : null
      const buffered = readBuffer(day)
      const mine = onScreen ?? buffered?.source ?? null
      const mineBase = onScreen !== null ? live.current.baseSha : buffered?.baseSha ?? null
      if (mine === null || mine === start) {
        clearBuffer(day)
        if (onScreen === null) show(start, base)
        else setBaseSha(base)
        v.maySave = true
        setState("saved")
      } else {
        if (onScreen === null) show(mine, mineBase)
        // Written over this very draft (or there is none): it only needs sending.
        if (!theirs || buffered?.seen === theirs.updated_at) {
          v.maySave = true
          setState("dirty")
          setNotice("Restored text from this browser that hadn't reached the server yet.")
          timer.current = setTimeout(() => void saveRef.current(), PAUSE_MS)
        } else {
          setConflict({ reason: "draft", draft: theirs })
          setState("conflict")
          return
        }
      }
      if (theirs && repo && theirs.base_sha !== repo.sha && theirs.source !== repo.source) {
        setConflict({ repo, reason: "load" })
      }
    }

    const load = () => {
      if (retry) { clearTimeout(retry); retry = null }
      apiGet<DayPayload>(`/api/write/day/${day}`, opts()).then((payload) => { if (!cancelled) opened(payload) }).catch((e) => {
        if (cancelled) return
        setError(e instanceof ApiError ? e.message : "Could not reach the server.")
        // Carry on from this browser's buffer if there is one, but send nothing:
        // the draft it would replace, unread, may be newer.
        const buffered = readBuffer(day)
        if (loadedFor.current !== day && buffered) show(buffered.source, buffered.baseSha)
        setState(loadedFor.current === day ? "offline" : "error")
        retryLoad.current = load
        retry = setTimeout(load, RETRY_MS)
      })
    }
    load()

    return () => {
      cancelled = true
      retryLoad.current = null
      if (retry) clearTimeout(retry)
      // Leaving a day with unsent text: send it on the way out, after any save
      // still under way. (live.current already names the next day; its text is
      // still this day's.) If it's refused it stays buffered, and comes up as a
      // conflict when the day is next opened.
      const { source: s, baseSha: b, token: t } = live.current
      if (loadedFor.current === day && v.maySave && s && s !== sent.current.source) {
        void (inFlight.current ?? Promise.resolve())
          .then(() => apiPut(`/api/write/day/${day}`, { source: s, baseSha: b, seen: v.at, replace: v.replacing }, { token: t }))
          .then(() => clearBuffer(day)).catch(() => { /* stays buffered */ })
      }
    }
  }, [iso, hasToken, reloadTick, opts])

  // ── save ──
  const save = useCallback(async (force = false) => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const day = live.current.iso
    while (inFlight.current) await inFlight.current
    const v = version.current
    const { source: s, baseSha: b } = live.current
    if (live.current.iso !== day || loadedFor.current !== day || !s || !v.maySave) return
    if (!force && s === sent.current.source && b === sent.current.baseSha) { setState("saved"); return }
    setState("saving")
    lastPut.current = Date.now()
    const put = async () => {
      try {
        const res = await apiPut<{ updated_at: string }>(`/api/write/day/${day}`, { source: s, baseSha: b, seen: v.at, replace: v.replacing }, opts())
        v.at = res.updated_at
        v.replacing = false
        if (version.current !== v) return
        sent.current = { source: s, baseSha: b }
        setSavedAt(Date.parse(res.updated_at))
        setError(null)
        if (live.current.source === s) { clearBuffer(day); setState("saved") } else setState("dirty")
      } catch (e) {
        if (version.current !== v) return
        const theirs = e instanceof ApiError && e.status === 409 ? (e.body as { draft?: DraftRow | null })?.draft : null
        if (theirs) { setError(null); meetDraft(day, v, theirs); return }
        const offline = !(e instanceof ApiError)
        setState(offline ? "offline" : "error")
        setError(offline ? "Offline: kept in this browser, will retry." : (e as ApiError).message)
        timer.current = setTimeout(() => void saveRef.current(), RETRY_MS)
      }
    }
    const running = put()
    inFlight.current = running
    await running
    if (inFlight.current === running) inFlight.current = null
  }, [opts, meetDraft])
  const saveRef = useRef(save)
  useLayoutEffect(() => { saveRef.current = save })

  useEffect(() => {
    if (loadedFor.current !== iso || !source) return
    if (source === sent.current.source && baseSha === sent.current.baseSha) return
    const v = version.current
    // Until the server's draft has been compared, the buffer keeps the version it was written over.
    const seen = v.maySave ? v.at : readBuffer(iso)?.seen ?? null
    writeBuffer(iso, { source, at: Date.now(), baseSha, seen })
    if (!v.maySave) return
    setState((s) => (s === "offline" || s === "error" ? s : "dirty"))
    if (timer.current) clearTimeout(timer.current)
    const wait = Math.max(PAUSE_MS, MIN_GAP_MS - (Date.now() - lastPut.current))
    timer.current = setTimeout(() => void save(), wait)
  }, [source, baseSha, iso, save])

  useEffect(() => {
    const online = () => { if (retryLoad.current) retryLoad.current(); else void save() }
    const leaving = (e: BeforeUnloadEvent) => {
      if (loadedFor.current && live.current.source !== sent.current.source) e.preventDefault()
    }
    window.addEventListener("online", online)
    window.addEventListener("beforeunload", leaving)
    return () => {
      window.removeEventListener("online", online)
      window.removeEventListener("beforeunload", leaving)
      if (timer.current) clearTimeout(timer.current)
    }
  }, [save])

  // Images are private until commit: fetch each with the token, show it as a blob.
  useEffect(() => {
    const missing = media.filter((m) => !m.url)
    if (!missing.length || !hasToken) return
    let current = true
    for (const m of missing) {
      // Raw fetch on purpose (gotcha #19's exception): the body is an image, not JSON.
      fetch(`/api/write/media/${iso}/${encodeURIComponent(m.name)}`, { headers: { Authorization: `Bearer ${live.current.token}` } })
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
        .then((b) => {
          if (!current) return
          const url = URL.createObjectURL(b)
          setMedia((all) => all.map((x) => (x.name === m.name && !x.url ? { ...x, url } : x)))
        })
        .catch(() => { /* the preview shows it as missing until commit */ })
    }
    return () => { current = false }
  }, [media, iso, hasToken])

  // Object URLs belong to the day; let them go when it changes.
  const mediaRef = useRef(media)
  useEffect(() => { mediaRef.current = media }, [media])
  useEffect(() => () => { for (const m of mediaRef.current) if (m.url) URL.revokeObjectURL(m.url) }, [iso])

  // ── edits ──
  const update = useCallback((fn: (d: DailyDoc) => DailyDoc) => setDoc((d) => (d ? fn(d) : d)), [])

  /** Replace the whole note (history restore, take the repo's version). */
  const replace = useCallback((text: string, sha?: string | null) => {
    template.current = text
    setDoc(parseDaily(text, live.current.iso))
    if (sha !== undefined) setBaseSha(sha)
  }, [])

  const resolveConflict = useCallback((keep: "mine" | "theirs") => {
    const c = conflict
    if (!c) return
    if (c.reason === "draft") {
      const { draft } = c
      const v = version.current
      v.at = draft.updated_at
      v.maySave = true
      sent.current = { source: draft.source, baseSha: draft.base_sha }
      setConflict(null)
      setMedia((had) => [...had, ...draft.media.filter((name) => !had.some((m) => m.name === name)).map((name) => ({ name, url: "" }))])
      if (keep === "theirs") {
        replace(draft.source, draft.base_sha)
        clearBuffer(live.current.iso)
        setSavedAt(Date.parse(draft.updated_at))
        setState("saved")
      } else {
        v.replacing = true
        void save(true)
      }
      return
    }
    if (keep === "theirs" && c.repo) replace(c.repo.source, c.repo.sha)
    // Keeping mine: accept that the commit will replace master's copy.
    else setBaseSha(c.repo?.sha ?? null)
    setRepo(c.repo)
    setConflict(null)
  }, [conflict, replace, save])

  const discard = useCallback(async () => {
    const day = live.current.iso
    const v = version.current
    // Hold saves first: one landing after the delete would bring the draft back.
    const could = v.maySave
    v.maySave = false
    await inFlight.current
    try {
      await apiDelete(`/api/write/day/${day}`, undefined, opts())
    } catch (e) {
      v.maySave = could
      setError(e instanceof ApiError ? e.message : "Could not reach the server; nothing was discarded.")
      return
    }
    clearBuffer(day)
    setReloadTick((n) => n + 1)
  }, [opts])

  const uploadImage = useCallback(async (file: File): Promise<string> => {
    const day = live.current.iso
    const res = await apiPost<{ name: string }>(
      `/api/write/media?iso=${day}&name=${encodeURIComponent(file.name || "pasted")}`,
      file,
      { ...opts(), headers: { "Content-Type": file.type } },
    )
    if (live.current.iso !== day) return res.name
    // Shown from the file itself: no round trip for an image we already have.
    setMedia((m) => [...m.filter((x) => x.name !== res.name), { name: res.name, url: URL.createObjectURL(file) }])
    return res.name
  }, [opts])

  const commit = useCallback(async (images?: { card: string; plate: string }) => {
    const day = live.current.iso
    await save()
    const { source: s, baseSha: b } = live.current
    const v = version.current
    if (live.current.iso !== day) throw new CommitStopped("The day changed before the commit began. Nothing was committed.")
    if (!v.maySave) throw new CommitStopped("This draft differs from the server's. Settle that first; nothing was committed.")
    try {
      const res = await apiPost<{ commit: string; url: string; sha: string; committed_at: string; updated_at: string | null; images: string[]; held: string[] }>(
        "/api/write/commit", { iso: day, source: s, baseSha: b, seen: v.at, ...images }, opts(),
      )
      if (res.updated_at) v.at = res.updated_at
      // Another day is open by now: this commit's sha and text are not its own.
      if (version.current !== v) {
        if (readBuffer(day)?.source === s) clearBuffer(day)
        return res
      }
      sent.current = { source: s, baseSha: res.sha }
      setBaseSha(res.sha)
      setRepo({ source: s, sha: res.sha })
      setCommittedAt(res.committed_at)
      if (live.current.source === s) clearBuffer(day)
      return res
    } catch (e) {
      if (version.current === v && e instanceof ApiError && e.status === 409) {
        const body = e.body as { conflict?: boolean; repo?: RepoNote | null; draft?: DraftRow | null } | undefined
        if (body?.draft) meetDraft(day, v, body.draft)
        else if (body?.conflict) setConflict({ repo: body.repo ?? null, reason: "commit" })
      }
      throw e
    }
  }, [opts, save, meetDraft])

  const unpublishedChanges = Boolean(repo && source !== repo.source) || (!repo && Boolean(doc?.body.trim()))

  return {
    doc, source, state, savedAt, committedAt, repo, media, conflict, notice, error, baseSha, unpublishedChanges,
    update, replace, save, discard, commit, uploadImage, resolveConflict,
    dismissNotice: () => setNotice(null),
  }
}
