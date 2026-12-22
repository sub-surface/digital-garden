import { useState, useEffect, useRef } from "react"
import { useAuth } from "@/hooks/useAuth"
import { WikiMarkdownEditor } from "../WikiMarkdownEditor"
import { WikiAuthModal } from "./WikiAuthModal"
import { useStore } from "@/store"
import { resolveSlug } from "@/lib/content-loader"
import { ApiError, apiPost, apiErrorMessage } from "@/lib/api"
import { useTurnstile } from "@/hooks/useTurnstile"
import { readDraft, useWikiDraft } from "./useWikiDraft"


interface Props {
  slug: string
}

/** An unsent edit, and the page source it was made from. */
interface EditDraft { content: string; base: string; editSummary: string }

function computeChangeSummary(original: string, current: string): { added: number; removed: number } {
  const origLines = original.split("\n")
  const currLines = current.split("\n")
  const origSet = new Set(origLines)
  const currSet = new Set(currLines)
  let added = 0
  let removed = 0
  for (const line of currLines) {
    if (!origSet.has(line)) added++
  }
  for (const line of origLines) {
    if (!currSet.has(line)) removed++
  }
  return { added, removed }
}

/** Keyed by page, so nothing of one page's edit can end up in another's. */
export function WikiEditPage({ slug }: Props) {
  return <EditForm key={slug} slug={slug} />
}

function EditForm({ slug }: Props) {
  const { session, role, loading } = useAuth()
  const [showAuth, setShowAuth] = useState(false)
  const [content, setContent] = useState("")
  const [originalContent, setOriginalContent] = useState("")
  const [loadingContent, setLoadingContent] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{ prUrl: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editSummary, setEditSummary] = useState("")

  /** The page as it is on master now, when that isn't what this edit was made from. */
  const [conflict, setConflict] = useState<string | null>(null)
  const [restored, setRestored] = useState(false)

  const contentIndex = useStore((s) => s.contentIndex)
  const resolvedKey = contentIndex ? (resolveSlug(slug, contentIndex) ?? slug) : slug
  const contentPath = contentIndex?.[resolvedKey]?.contentPath || `${resolvedKey}.md`

  const draftKey = `wiki-edit-draft:${slug.toLowerCase()}`
  const hasChanges = content !== originalContent
  const { failed: draftFailed } = useWikiDraft<EditDraft>(draftKey, loadingContent || loadError
    ? undefined
    : result || !hasChanges ? null : { content, base: originalContent, editSummary })

  // The index can arrive after the page does and point somewhere else; by then
  // there may be an edit under way, which nothing fetched may replace.
  const edited = useRef(false)
  useEffect(() => { edited.current = hasChanges })

  useEffect(() => {
    if (edited.current) return
    let current = true
    async function fetchContent() {
      setLoadingContent(true)
      setLoadError(null)
      try {
        const res = await fetch(`/content/${contentPath}`)
        if (!res.ok) throw new Error(`Failed to fetch page content`)
        const ct = res.headers.get("content-type") || ""
        if (ct.includes("text/html")) throw new Error("Page source not found")
        const text = await res.text()
        if (!current) return
        const kept = readDraft<EditDraft>(draftKey)
        const mine = kept && typeof kept.content === "string" && typeof kept.base === "string" && kept.content !== text ? kept : null
        setContent(mine?.content ?? text)
        setOriginalContent(mine?.base ?? text)
        setEditSummary(mine?.editSummary ?? "")
        setRestored(Boolean(mine))
        setConflict(null)
      } catch (e) {
        if (current) setLoadError(e instanceof Error ? e.message : String(e))
      } finally {
        if (current) setLoadingContent(false)
      }
    }
    void fetchContent()
    return () => { current = false }
  }, [contentPath, draftKey])

  const turnstile = useTurnstile(Boolean(session && role !== "pending"))
  const turnstileToken = turnstile.token

  const handleSubmit = async () => {
    if (!session || !turnstileToken || !editSummary.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      const data = await apiPost<{ prUrl?: string }>("/api/edit", {
        slug,
        base: originalContent,
        content,
        turnstileToken,
        editSummary: editSummary.trim(),
      }, { token: session.access_token })
      if (data.prUrl) setResult({ prUrl: data.prUrl })
    } catch (e) {
      const current = e instanceof ApiError && e.status === 409 ? (e.body as { current?: unknown } | undefined)?.current : undefined
      if (typeof current === "string") setConflict(current)
      else setError(apiErrorMessage(e, "Submission failed."))
      turnstile.reset()
    } finally {
      setSubmitting(false)
    }
  }

  const changeSummary = hasChanges ? computeChangeSummary(originalContent, content) : null

  if (!loading && !session) {
    return (
      <div className="wiki-form-page">
        <h1 className="wiki-form-heading">Sign in to edit</h1>
        <p className="wiki-form-hint">You need an approved account to edit wiki pages.</p>
        <button className="wiki-form-btn" onClick={() => setShowAuth(true)}>Sign In</button>
        {showAuth && <WikiAuthModal onClose={() => setShowAuth(false)} />}
      </div>
    )
  }

  if (!loading && role === "pending") {
    return (
      <div className="wiki-form-page">
        <h1 className="wiki-form-heading">Account Pending</h1>
        <p className="wiki-form-hint">
          Your account is awaiting admin approval. You will be able to edit once approved.
        </p>
      </div>
    )
  }

  if (result) {
    return (
      <div className="wiki-form-page">
        <div className="wiki-form-terminal-box">
          <p className="wiki-form-prompt">&gt; edit submitted.</p>
          <p className="wiki-form-prompt">&gt; pull request opened.</p>
          <p className="wiki-form-prompt wiki-form-success">&gt; status: pending review.</p>
          <p style={{ marginTop: "2rem" }}>
            Your edit has been submitted for review.{" "}
            <a href={result.prUrl} target="_blank" rel="noopener noreferrer" className="wiki-form-link">
              View pull request &rarr;
            </a>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="wiki-form-page" style={{ maxWidth: '800px' }}>
      <h1 className="wiki-form-heading">
        Editing: {slug.split("/").pop()?.replace(/-/g, " ")}
      </h1>
      <p className="wiki-form-subheading">
        Changes will be submitted as a pull request for review.
      </p>

      {loadingContent && <p className="wiki-form-hint">Loading page content...</p>}
      {loadError && <div className="wiki-form-error">&gt; {loadError}</div>}

      {!loadingContent && !loadError && (
        <>
          {restored && (
            <p className="wiki-form-hint" role="status">
              This is your unsent edit, kept from last time.{" "}
              <button
                type="button"
                className="wiki-form-btn wiki-form-btn-secondary"
                onClick={() => { setContent(originalContent); setEditSummary(""); setRestored(false) }}
              >
                Undo it
              </button>
            </p>
          )}
          <WikiMarkdownEditor
            value={content}
            onChange={setContent}
            placeholder="Edit the page content..."
            minHeight={500}
          />

          {hasChanges && changeSummary && (
            <div className="wiki-change-summary">
              <span className="wiki-change-added">+{changeSummary.added} line{changeSummary.added !== 1 ? "s" : ""} added</span>
              <span className="wiki-change-removed">-{changeSummary.removed} line{changeSummary.removed !== 1 ? "s" : ""} removed</span>
              <span className="wiki-change-note">Review your changes above before submitting.</span>
            </div>
          )}

          <div className="wiki-form-field" style={{ marginTop: "var(--space-4)" }}>
            <label className="wiki-form-label" htmlFor="edit-summary">
              Edit summary <span className="wiki-form-required">*</span>
            </label>
            <input
              id="edit-summary"
              name="edit-summary"
              className="wiki-form-input"
              type="text"
              value={editSummary}
              onChange={(e) => setEditSummary(e.target.value.slice(0, 200))}
              placeholder="Briefly describe your changes..."
              maxLength={200}
              required
            />
            <span className="wiki-form-field-hint">{editSummary.length}/200</span>
          </div>

          <div className="wiki-form-turnstile">
            <div ref={turnstile.containerRef} />
          </div>

          {error && <div className="wiki-form-error">&gt; {error}</div>}
          {draftFailed && <div className="wiki-form-error">&gt; This browser couldn't keep a copy of your edit. Copy it somewhere before you leave.</div>}
          {conflict !== null && (
            <div className="wiki-form-error" role="alert">
              <p>&gt; Someone else's change to this page was merged after you opened it. Nothing was submitted, and your text is still above.</p>
              <details>
                <summary>The page as it is now</summary>
                <textarea className="wiki-form-textarea" readOnly rows={14} value={conflict} aria-label="The page as it is now" />
              </details>
              <p>Copy across what's different, so your edit doesn't undo it. Then carry on and submit again.</p>
              <button
                type="button"
                className="wiki-form-btn wiki-form-btn-secondary"
                onClick={() => { setOriginalContent(conflict); setConflict(null) }}
              >
                I've brought my text up to date
              </button>
            </div>
          )}

          <div className="wiki-form-actions">
            <button
              className="wiki-form-btn"
              onClick={handleSubmit}
              disabled={submitting || !turnstileToken || !hasChanges || !editSummary.trim() || conflict !== null}
            >
              {submitting ? "Submitting..." : "Submit Edit"}
            </button>
            {!hasChanges && (
              <span className="wiki-form-hint" style={{ margin: 0 }}>No changes to submit</span>
            )}
          </div>

          <p className="wiki-form-hint">
            Edits are reviewed before publishing. A pull request will be opened in the repo.
          </p>
        </>
      )}
    </div>
  )
}
