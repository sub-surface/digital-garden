import { useState } from "react"
import { useAuth } from "@/hooks/useAuth"
import { WikiMarkdownEditor } from "../WikiMarkdownEditor"
import { WikiAuthModal } from "./WikiAuthModal"
import { apiPost, apiErrorMessage } from "@/lib/api"
import { useTurnstile } from "@/hooks/useTurnstile"
import { TYPE_CONFIG, articleTemplate, retarget, type ArticleType } from "./articleTemplates"
import { readDraft, useWikiDraft } from "./useWikiDraft"


interface NewDraft { articleType: ArticleType; title: string; content: string; editSummary: string }

export function WikiNewPage() {
  const { session, role, loading } = useAuth()
  const [showAuth, setShowAuth] = useState(false)
  // `/new?title=…` (from a not-written-yet link's 404 page) pre-fills the title,
  // and keeps its own draft: following one doesn't disturb another.
  const [asked] = useState(() =>
    typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("title") ?? "",
  )
  const draftKey = asked ? `wiki-new-draft:${asked.trim().toLowerCase()}` : "wiki-new-draft"
  const [kept] = useState(() => {
    const d = readDraft<NewDraft>(draftKey)
    return d && d.articleType in TYPE_CONFIG && typeof d.title === "string" && typeof d.content === "string" ? d : null
  })
  const [step, setStep] = useState(kept ? 3 : 1)
  const [articleType, setArticleType] = useState<ArticleType>(kept?.articleType ?? "philosopher")
  const [title, setTitle] = useState(kept?.title ?? asked)
  const [content, setContent] = useState(kept?.content ?? "")
  const [restored, setRestored] = useState(Boolean(kept))
  /** What the text in the editor was last set up as. */
  const [filled, setFilled] = useState<{ type: ArticleType; title: string } | null>(kept ? { type: kept.articleType, title: kept.title } : null)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{ prUrl: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editSummary, setEditSummary] = useState(kept?.editSummary ?? "")

  const written = Boolean(content.trim()) && !(filled && content === articleTemplate(filled.type, filled.title))
  // The type and title the text was set up as, not ones picked but not yet applied to it.
  const { failed: draftFailed } = useWikiDraft<NewDraft>(draftKey, result || !written || !filled
    ? null
    : { articleType: filled.type, title: filled.title, content, editSummary })

  const discardDraft = () => {
    setContent("")
    setEditSummary("")
    setTitle(asked)
    setFilled(null)
    setRestored(false)
    setStep(1)
  }

  // Generate filename slug from title
  const fileSlug = title
    .trim()
    .replace(/[^a-zA-Z0-9\s-]/g, "")
    .replace(/\s+/g, "-")

  // On to the editor: a blank one gets the template, but an article that's been
  // started only has its title (and type) brought up to date.
  const advanceToEditor = () => {
    const to = { type: articleType, title: title.trim() }
    setContent(written && filled ? retarget(content, filled, to) : articleTemplate(to.type, to.title))
    setFilled(to)
    setStep(3)
  }


  const turnstile = useTurnstile(Boolean(step === 3 && !!session))
  const turnstileToken = turnstile.token

  const handleSubmit = async () => {
    if (!session || !turnstileToken || !editSummary.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      const config = TYPE_CONFIG[articleType]
      const filePath = `${config.folder}/${fileSlug}.md`

      const data = await apiPost<{ prUrl?: string }>("/api/new", {
        title: title.trim(),
        filePath,
        content,
        articleType,
        turnstileToken,
        editSummary: editSummary.trim(),
      }, { token: session.access_token })
      if (data.prUrl) setResult({ prUrl: data.prUrl })
    } catch (e) {
      setError(apiErrorMessage(e, "Submission failed."))
      turnstile.reset()
    } finally {
      setSubmitting(false)
    }
  }

  // Auth gate
  if (!loading && !session) {
    return (
      <div className="wiki-form-page">
        <h1 className="wiki-form-heading">Sign in to create</h1>
        <p className="wiki-form-hint">You need an approved account to create wiki pages.</p>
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
          Your account is awaiting admin approval. You will be able to create pages once approved.
        </p>
      </div>
    )
  }

  if (result) {
    return (
      <div className="wiki-form-page">
        <div className="wiki-form-terminal-box">
          <p className="wiki-form-prompt">&gt; article created.</p>
          <p className="wiki-form-prompt">&gt; pull request opened.</p>
          <p className="wiki-form-prompt wiki-form-success">&gt; status: pending review.</p>
          <p style={{ marginTop: "2rem" }}>
            Your article has been submitted for review.{" "}
            <a href={result.prUrl} target="_blank" rel="noopener noreferrer" className="wiki-form-link">
              View pull request &rarr;
            </a>
          </p>
        </div>
      </div>
    )
  }

  const STEPS = ["Type", "Title", "Content"]

  return (
    <div className="wiki-form-page" style={{ maxWidth: '800px' }}>
      <h1 className="wiki-form-heading">Add Article</h1>
      <p className="wiki-form-subheading">
        Create a new wiki page. Changes are submitted as a pull request for review.
      </p>

      <div className="wiki-form-steps">
        {STEPS.map((label, i) => {
          const s = i + 1
          return (
            <span
              key={s}
              className={`wiki-form-step ${step === s ? "wiki-form-step-active" : ""} ${step > s ? "wiki-form-step-done" : ""}`}
            >
              {label}
            </span>
          )
        })}
      </div>

      {/* Step 1: Article type */}
      {step === 1 && (
        <div>
          <p className="wiki-form-hint">What kind of article are you creating?</p>
          <div className="wiki-new-type-grid">
            {(Object.entries(TYPE_CONFIG) as [ArticleType, typeof TYPE_CONFIG[ArticleType]][]).map(([key, config]) => (
              <button
                key={key}
                type="button"
                className={`wiki-new-type-card ${articleType === key ? "wiki-new-type-card-active" : ""}`}
                onClick={() => setArticleType(key)}
              >
                <span className="wiki-new-type-label">{config.label}</span>
                <span className="wiki-new-type-desc">{config.description}</span>
              </button>
            ))}
          </div>
          <div className="wiki-form-actions">
            <button className="wiki-form-btn" onClick={() => setStep(2)}>
              Next: Title &rarr;
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Title */}
      {step === 2 && (
        <div>
          <div className="wiki-form-field">
            <label className="wiki-form-label" htmlFor="new-title">
              Article Title <span className="wiki-form-required">*</span>
            </label>
            <input
              id="new-title"
              name="article-title"
              className="wiki-form-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Baruch de Spinoza"
              autoFocus
            />
          </div>
          {title.trim() && (
            <p className="wiki-form-hint" style={{ marginTop: 'var(--space-2)' }}>
              File: <code>{TYPE_CONFIG[articleType].folder}/{fileSlug}.md</code>
            </p>
          )}
          <div className="wiki-form-actions">
            <button className="wiki-form-btn wiki-form-btn-secondary" onClick={() => setStep(1)}>
              &larr; Back
            </button>
            <button
              className="wiki-form-btn"
              disabled={!title.trim()}
              onClick={advanceToEditor}
            >
              Next: Content &rarr;
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Editor */}
      {step === 3 && (
        <div>
          {restored && (
            <p className="wiki-form-hint" role="status">
              Picked up where you left off with "{title}".{" "}
              <button type="button" className="wiki-form-btn wiki-form-btn-secondary" onClick={discardDraft}>Start over</button>
            </p>
          )}
          <WikiMarkdownEditor
            value={content}
            onChange={setContent}
            placeholder="Write your article..."
            minHeight={500}
          />

          <div className="wiki-form-field" style={{ marginTop: "var(--space-4)" }}>
            <label className="wiki-form-label" htmlFor="new-summary">
              Edit summary <span className="wiki-form-required">*</span>
            </label>
            <input
              id="new-summary"
              name="edit-summary"
              className="wiki-form-input"
              type="text"
              value={editSummary}
              onChange={(e) => setEditSummary(e.target.value.slice(0, 200))}
              placeholder="Briefly describe this article..."
              maxLength={200}
              required
            />
            <span className="wiki-form-field-hint">{editSummary.length}/200</span>
          </div>

          <div className="wiki-form-turnstile">
            <div ref={turnstile.containerRef} />
          </div>

          {error && <div className="wiki-form-error">&gt; {error}</div>}
          {draftFailed && <div className="wiki-form-error">&gt; This browser couldn't keep a copy of your article. Copy it somewhere before you leave.</div>}

          <div className="wiki-form-actions">
            <button className="wiki-form-btn wiki-form-btn-secondary" onClick={() => setStep(2)}>
              &larr; Back
            </button>
            <button
              className="wiki-form-btn"
              onClick={handleSubmit}
              disabled={submitting || !turnstileToken || !content.trim() || !editSummary.trim()}
            >
              {submitting ? "Submitting..." : "Submit Article"}
            </button>
          </div>

          <p className="wiki-form-hint">
            Articles are reviewed before publishing. A pull request will be opened in the repo.
          </p>
        </div>
      )}
    </div>
  )
}
