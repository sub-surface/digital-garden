import { useState, useEffect, useRef } from "react"
import { apiPost, apiErrorMessage } from "@/lib/api"
import { useTurnstile } from "@/hooks/useTurnstile"
import { MAX_PROFILE_IMAGE_BYTES, MAX_PROFILE_IMAGE_LABEL } from "@/config/limits"
import { readDraft, useWikiDraft } from "./useWikiDraft"


// ── Survey question definitions ──

interface Question {
  key: string
  label: string
  tooltip?: string
  options: string[]
}

const METAPHYSICS_QUESTIONS: Question[] = [
  { key: "apriori", label: "A priori knowledge", tooltip: "Knowledge that is independent of all experience (e.g., 2+2=4 or 'all bachelors are unmarried').", options: ["Yes", "No"] },
  { key: "abstractObjects", label: "Abstract objects", tooltip: "Platonism: abstract objects (numbers, sets) exist. Nominalism: they are just names/labels.", options: ["Platonism", "Nominalism"] },
  { key: "analyticSynthetic", label: "Analytic-synthetic distinction", tooltip: "Whether some truths are true by definition (analytic) or by facts about the world (synthetic).", options: ["Yes", "No"] },
  { key: "epistemicJustification", label: "Epistemic justification", tooltip: "Internalism: justification depends on mental states. Externalism: it depends on external facts (like reliability).", options: ["Internalism", "Externalism"] },
  { key: "externalWorld", label: "External world", tooltip: "Idealism: reality is mental. Skepticism: we can't know if an external world exists. Realism: it exists objectively.", options: ["Idealism", "Skepticism", "Non-skeptical realism"] },
  { key: "freeWill", label: "Free will", tooltip: "Compatibilism: free will is compatible with determinism. Libertarianism: we have free choice in an indeterministic world.", options: ["Compatibilism", "Libertarianism", "No free will"] },
  { key: "knowledge", label: "Knowledge", tooltip: "Empiricism: all knowledge comes from experience. Rationalism: some knowledge comes from pure reason.", options: ["Empiricism", "Rationalism"] },
  { key: "knowledgeClaims", label: "Knowledge claims", tooltip: "Does the truth of 'S knows p' depend on the context (contextualism), the speaker's standards (relativism), or is it fixed (invariantism)?", options: ["Contextualism", "Invariantism", "Relativism"] },
  { key: "mentalContent", label: "Mental content", tooltip: "Internalism: mental states are entirely 'in the head'. Externalism: they are partly determined by the environment.", options: ["Internalism", "Externalism"] },
  { key: "mind", label: "Mind", tooltip: "Physicalism: everything is physical. Non-physicalism: there are non-physical mental properties or substances.", options: ["Physicalism", "Non-physicalism"] },
  { key: "perceptualExperience", label: "Perceptual experience", tooltip: "The nature of perception: through sense-data, direct representation, or the presence of mind-independent objects.", options: ["Disjunctivism", "Qualia theory", "Representationalism", "Sense-datum theory"] },
  { key: "personalIdentity", label: "Personal identity", tooltip: "What makes you the same person over time? Biological continuity, psychological continuity, or a 'further fact' (like a soul)?", options: ["Biological view", "Psychological view", "Further-fact view"] },
  { key: "teletransporter", label: "Teletransporter (Survival or Death?)", tooltip: "If a machine scans and destroys your body to build a perfect replica elsewhere, do you survive or die?", options: ["Survival", "Death"] },
  { key: "time", label: "Time", tooltip: "A-theory: there is an objective 'now' and time flows. B-theory: all moments in time are equally real in a 4D block.", options: ["A-theory", "B-theory"] },
  { key: "truth", label: "Truth", tooltip: "Correspondence: truth matches reality. Deflationary: truth is just a linguistic tool. Epistemic: truth is what can be justified.", options: ["Correspondence", "Deflationary", "Epistemic"] },
  { key: "vagueness", label: "Vagueness", tooltip: "Is vagueness a feature of our language (semantic), our knowledge (epistemic), or the world itself (metaphysical)?", options: ["Epistemic", "Metaphysical", "Semantic"] },
]

const VALUE_QUESTIONS: Question[] = [
  { key: "aestheticValue", label: "Aesthetic value", tooltip: "Objective: beauty and art have inherent worth. Subjective: beauty is in the eye of the beholder.", options: ["Objective", "Subjective"] },
  { key: "eatingAnimals", label: "Eating animals", tooltip: "The ethical status of consuming animal products.", options: ["Omnivorism", "Vegetarianism", "Veganism"] },
  { key: "experienceMachine", label: "Experience machine (Would you enter?)", tooltip: "If a machine could give you any experience you desired, but it wasn't real, would you plug in for life?", options: ["Yes", "No"] },
  { key: "footbridge", label: "Footbridge (Push or Don't Push?)", tooltip: "To save five people from a trolley, would you push a large person off a bridge to stop it?", options: ["Push", "Don't push"] },
  { key: "gender", label: "Gender", tooltip: "Whether gender is a biological, psychological, or social category, or is entirely unreal.", options: ["Biological", "Psychological", "Social", "Unreal"] },
  { key: "meaningOfLife", label: "Meaning of life", tooltip: "Whether life has an objective purpose, a subjective meaning we create, or no meaning at all.", options: ["Subjective", "Objective", "Nonexistent"] },
  { key: "metaEthics", label: "Meta-ethics", tooltip: "Moral realism: moral facts are objective. Anti-realism: moral facts are mind-dependent or non-existent.", options: ["Moral realism", "Moral anti-realism"] },
  { key: "moralJudgment", label: "Moral judgment", tooltip: "Cognitivism: moral statements express beliefs (true/false). Non-cognitivism: they express emotions or commands.", options: ["Cognitivism", "Non-cognitivism"] },
  { key: "moralMotivation", label: "Moral motivation", tooltip: "Internalism: moral beliefs are enough to motivate. Externalism: they require a separate desire to act on them.", options: ["Internalism", "Externalism"] },
  { key: "moralPrinciples", label: "Moral principles", tooltip: "Generalism: ethics relies on universal rules. Particularism: ethics is context-dependent without fixed rules.", options: ["Generalism", "Particularism"] },
  { key: "normativeEthics", label: "Normative ethics", tooltip: "The framework for right action: consequences (consequentialism), duties (deontology), or character (virtue ethics).", options: ["Consequentialism", "Deontology", "Virtue ethics"] },
  { key: "politicalPhilosophy", label: "Political philosophy", tooltip: "Communitarianism (social bonds), egalitarianism (equality), or libertarianism (individual liberty).", options: ["Communitarianism", "Egalitarianism", "Libertarianism"] },
  { key: "race", label: "Race", tooltip: "Whether race is a biological category, a social construct, or an illusion.", options: ["Biological", "Social", "Unreal"] },
  { key: "trolleyProblem", label: "Trolley problem (Switch or Don't Switch?)", tooltip: "Would you flip a switch to divert a trolley, killing one person but saving five others?", options: ["Switch", "Don't switch"] },
]

const LOGIC_QUESTIONS: Question[] = [
  { key: "lawsOfNature", label: "Laws of nature", tooltip: "Humean: laws are just patterns of events. Non-Humean: laws are necessary forces that govern the world.", options: ["Humean", "Non-Humean"] },
  { key: "logic", label: "Logic", tooltip: "Classical: standard logic (laws of identity, non-contradiction). Non-classical: alternative systems (e.g., allowing contradictions or multiple truth values).", options: ["Classical", "Non-classical"] },
  { key: "newcomb", label: "Newcomb's problem", tooltip: "A paradox of decision theory involving a predictor who knows your choice before you make it.", options: ["One box", "Two boxes"] },
  { key: "properNames", label: "Proper names", tooltip: "Fregean: names refer via a description. Millian: names refer directly to the object itself.", options: ["Fregean", "Millian"] },
  { key: "science", label: "Science", tooltip: "Scientific realism: science describes the real world. Anti-realism: science is just a tool for prediction and organizing observations.", options: ["Scientific realism", "Scientific anti-realism"] },
]

const METAPHILOSOPHY_QUESTIONS: Question[] = [
  { key: "aimOfPhilosophy", label: "Aim of philosophy", tooltip: "What is the ultimate goal? Pure truth, deeper understanding, practical wisdom, or personal happiness?", options: ["Truth/knowledge", "Understanding", "Wisdom", "Happiness"] },
  { key: "god", label: "God", tooltip: "The existence of a supreme being.", options: ["Theism", "Atheism"] },
  { key: "philosophicalMethods", label: "Philosophical methods", tooltip: "The primary tools used: logic, intuition, empirical data, phenomenology, or thought experiments.", options: ["Conceptual analysis", "Empirical philosophy", "Formal philosophy", "Intuition-based", "Phenomenology", "Thought experiments"] },
  { key: "philosophicalProgress", label: "Philosophical progress", tooltip: "Whether philosophy actually makes progress in solving its core problems.", options: ["A lot", "A little", "None"] },
]

const ALL_QUESTIONS = [...METAPHYSICS_QUESTIONS, ...VALUE_QUESTIONS, ...LOGIC_QUESTIONS, ...METAPHILOSOPHY_QUESTIONS]

// ── Form state type ──

type FormData = {
  name: string
  username: string
  pronouns: string
  imageUrl: string
  imageBase64: string      // base64 payload (no data-URL prefix)
  imageFilename: string    // original filename for extension
  tradition: string
  aos: string
  influences: string
  additionalNotes: string
  bodyContent: string
  [key: string]: string
}

const INITIAL_FORM: FormData = {
  name: "",
  username: "",
  pronouns: "",
  imageUrl: "",
  imageBase64: "",
  imageFilename: "",
  tradition: "",
  aos: "",
  influences: "",
  additionalNotes: "",
  bodyContent: "",
}

// ── Image upload field ──

const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"]

function ImageUploadField({
  imageUrl,
  imageBase64,
  imageFilename,
  onUrlChange,
  onUpload,
  onClear,
}: {
  imageUrl: string
  imageBase64: string
  imageFilename: string
  onUrlChange: (url: string) => void
  onUpload: (base64: string, filename: string, previewUrl: string) => void
  onClear: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [uploadError, setUploadError] = useState("")
  const hasUpload = !!imageBase64

  function handleFile(file: File) {
    setUploadError("")
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setUploadError("Unsupported format. Use JPEG, PNG, GIF, or WebP.")
      return
    }
    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      setUploadError(`Image must be ${MAX_PROFILE_IMAGE_LABEL} or less.`)
      return
    }
    const reader = new FileReader()
    reader.onload = (e) => {
      const dataUrl = e.target?.result as string
      // Strip data-URL prefix — keep only the base64 payload
      const base64 = dataUrl.split(",")[1]
      onUpload(base64, file.name, dataUrl)
    }
    reader.readAsDataURL(file)
  }

  return (
    <div className="wiki-form-field">
      <label className="wiki-form-label">Profile Image</label>

      {hasUpload ? (
        <div className="wiki-form-image-preview">
          <img src={`data:image/*;base64,${imageBase64}`} alt="Preview" className="wiki-form-image-thumb" />
          <div className="wiki-form-image-meta">
            <span className="wiki-form-image-filename">{imageFilename}</span>
            <button type="button" className="wiki-form-image-clear" onClick={onClear}>
              Remove
            </button>
          </div>
        </div>
      ) : (
        <div className="wiki-form-image-row">
          <input
            id="wiki-image-url-input"
            name="image-url"
            className="wiki-form-input wiki-form-image-url"
            type="url"
            value={imageUrl}
            onChange={(e) => onUrlChange(e.target.value)}
            placeholder="https://… (paste a URL)"
            aria-label="Image URL"
          />
          <span className="wiki-form-image-or">or</span>
          <button
            type="button"
            className="wiki-form-btn wiki-form-btn-secondary wiki-form-upload-btn"
            onClick={() => fileRef.current?.click()}
          >
            Upload file
          </button>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(",")}
            style={{ display: "none" }}
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) handleFile(file)
              // Reset so the same file can be re-selected after a clear
              e.target.value = ""
            }}
          />
        </div>
      )}

      {uploadError && <span className="wiki-form-upload-error">{uploadError}</span>}
      <span className="wiki-form-hint" style={{ margin: 0 }}>JPEG, PNG, GIF or WebP · max {MAX_PROFILE_IMAGE_LABEL}. The image will be committed to the repo alongside your profile.</span>
    </div>
  )
}

// ── Markdown toolbar ──

interface ToolbarAction {
  label: string
  title: string
  wrap?: [string, string]
  prefix?: string
  placeholder?: string
}

const TOOLBAR_ACTIONS: ToolbarAction[] = [
  { label: "B", title: "Bold", wrap: ["**", "**"], placeholder: "bold text" },
  { label: "I", title: "Italic", wrap: ["*", "*"], placeholder: "italic text" },
  { label: "H2", title: "Heading 2", prefix: "## " },
  { label: "H3", title: "Heading 3", prefix: "### " },
  { label: "\"", title: "Blockquote", prefix: "> " },
  { label: "`", title: "Inline code", wrap: ["`", "`"], placeholder: "code" },
  { label: "—", title: "Horizontal rule", prefix: "\n---\n" },
  { label: "•", title: "Bullet list item", prefix: "- " },
  { label: "🔗", title: "Link", wrap: ["[", "](url)"], placeholder: "link text" },
]

function applyToolbarAction(
  textarea: HTMLTextAreaElement,
  action: ToolbarAction,
  getValue: () => string,
  setValue: (v: string) => void,
) {
  const start = textarea.selectionStart
  const end = textarea.selectionEnd
  const text = getValue()
  const selected = text.slice(start, end)

  let newText: string
  let cursorStart: number
  let cursorEnd: number

  if (action.wrap) {
    const [open, close] = action.wrap
    const inner = selected || action.placeholder || ""
    newText = text.slice(0, start) + open + inner + close + text.slice(end)
    cursorStart = start + open.length
    cursorEnd = cursorStart + inner.length
  } else if (action.prefix) {
    // For prefixes, apply to the start of the line
    const lineStart = text.lastIndexOf("\n", start - 1) + 1
    newText = text.slice(0, lineStart) + action.prefix + text.slice(lineStart)
    cursorStart = start + action.prefix.length
    cursorEnd = end + action.prefix.length
  } else {
    return
  }

  setValue(newText)
  requestAnimationFrame(() => {
    textarea.focus()
    textarea.setSelectionRange(cursorStart, cursorEnd)
  })
}

function MarkdownEditor({
  value,
  onChange,
}: {
  value: string
  onChange: (v: string) => void
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  return (
    <div className="wiki-form-md-editor">
      <div className="wiki-form-md-toolbar" role="toolbar" aria-label="Markdown formatting">
        {TOOLBAR_ACTIONS.map((action) => (
          <button
            key={action.title}
            type="button"
            className="wiki-form-md-tool"
            title={action.title}
            // A press must not take the focus from the text; the button acts on click.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (textareaRef.current) {
                applyToolbarAction(textareaRef.current, action, () => value, onChange)
              }
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
      <textarea
        ref={textareaRef}
        id="wiki-submit-body"
        name="wiki-submit-body"
        className="wiki-form-textarea wiki-form-md-textarea"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Profile body markdown"
        placeholder={
          "Write your profile body here in Markdown.\n\n" +
          "You can write about yourself, elaborate on your positions, share relevant reading, etc.\n\n" +
          "— Images: ![alt text](https://url-to-image.jpg)\n" +
          "— Headings: ## Section Title\n" +
          "— Links: [link text](https://url)\n" +
          "— Bold: **text**  Italic: *text*\n" +
          "— Blockquote: > quoted text\n\n" +
          "MDX components are also supported — e.g. <Query filter=\"tag=ethics\" />\n\n" +
          "This section is optional."
        }
        rows={16}
        spellCheck
      />
      {value && (
        <div className="wiki-form-md-hint">
          {value.split(/\s+/).filter(Boolean).length} words
        </div>
      )}
    </div>
  )
}

// ── Survey question with "Other" support ──

function SurveyQuestion({
  question,
  value,
  onChange,
}: {
  question: Question
  value: string
  onChange: (key: string, value: string) => void
}) {
  const isOther = value.startsWith("__other__:")
  const selectValue = isOther ? "__other__" : value
  const otherInputValue = isOther ? value.replace("__other__:", "") : ""

  return (
    <div className="wiki-form-field">
      <label htmlFor={question.key} className="wiki-form-label" title={question.tooltip}>
        {question.label}
        {question.tooltip && <span className="wiki-form-tooltip-icon">?</span>}
      </label>
      <select
        id={question.key}
        className="wiki-form-select"
        value={selectValue}
        onChange={(e) => {
          if (e.target.value === "__other__") {
            onChange(question.key, "__other__:")
          } else {
            onChange(question.key, e.target.value)
          }
        }}
      >
        <option value="">— skip —</option>
        {question.options.map((opt) => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
        <option value="__other__">Other…</option>
      </select>
      {isOther && (
        <input
          id={`survey-other-${question.key}`}
          name={`survey-other-${question.key}`}
          type="text"
          className="wiki-form-input wiki-form-other-input"
          placeholder="Describe your position…"
          value={otherInputValue}
          onChange={(e) => onChange(question.key, "__other__:" + e.target.value)}
          aria-label={`Describe custom position for question ${question.key}`}
          autoFocus
        />
      )}
    </div>
  )
}

// ── Collapsible survey section ──

function SurveySection({
  title,
  questions,
  formData,
  onChange,
}: {
  title: string
  questions: Question[]
  formData: FormData
  onChange: (key: string, value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const answered = questions.filter((q) => formData[q.key]).length

  return (
    <div className="wiki-form-section">
      <button
        type="button"
        className="wiki-form-section-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="wiki-form-section-title">{title}</span>
        <span className="wiki-form-section-meta">
          {answered > 0 && <span className="wiki-form-answered">{answered}/{questions.length}</span>}
          <span className="wiki-form-caret">{open ? "▲" : "▼"}</span>
        </span>
      </button>

      {open && (
        <div className="wiki-form-section-body">
          {questions.map((q) => (
            <SurveyQuestion
              key={q.key}
              question={q}
              value={formData[q.key] ?? ""}
              onChange={onChange}
            />
          ))}
        </div>
      )}
    </div>
  )
}

// ── Main component (exported for route + MDX embed) ──

const DRAFT_KEY = "wiki-submit-draft"
const STEPS = ["Basic Info", "Survey", "Page Content", "Review & Submit"]
const TOTAL_STEPS = STEPS.length

/**
 * The form as a draft keeps it. An uploaded picture is too big to store, so it's
 * left out whole, and `reattach` remembers its name: half of it (the preview in
 * the URL field) used to be kept, and the profile was sent with no picture.
 */
type Draft = Partial<FormData> & { reattach?: string }
function toDraft({ imageBase64, ...rest }: FormData): Draft {
  return imageBase64 ? { ...rest, imageUrl: "", imageFilename: "", reattach: rest.imageFilename || "your picture" } : rest
}

/** A stored or uploaded draft, whatever it turns out to hold, back into a form. */
function fromDraft(raw: Draft | null): { form: FormData; reattach: string } {
  const form: FormData = { ...INITIAL_FORM }
  for (const [k, v] of Object.entries(raw ?? {})) if (typeof v === "string" && k !== "reattach") form[k] = v
  // Drafts from before pictures were left out properly.
  const lost = !form.imageBase64 && form.imageUrl.startsWith("data:")
  const reattach = typeof raw?.reattach === "string" ? raw.reattach : lost ? form.imageFilename || "your picture" : ""
  if (lost) form.imageUrl = form.imageFilename = ""
  return { form, reattach }
}

const isBlank = (data: FormData) => Object.entries(data).every(([k, v]) => v === (INITIAL_FORM[k] ?? ""))

function downloadDraft(data: FormData) {
  const blob = new Blob([JSON.stringify(toDraft(data), null, 2)], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `wiki-draft-${data.username || "profile"}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export function WikiSubmitForm() {
  const [step, setStep] = useState(1)
  const [kept] = useState(() => fromDraft(readDraft<Draft>(DRAFT_KEY)))
  const [formData, setFormData] = useState<FormData>(kept.form)
  /** The picture a restored draft had, until it's attached again or done without. */
  const [reattach, setReattach] = useState(kept.reattach)
  const [submitting, setSubmitting] = useState(false)
  const [result, setResult] = useState<{ prUrl: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draftSaved, setDraftSaved] = useState(false)
  const uploadDraftRef = useRef<HTMLInputElement>(null)

  const { failed: draftFailed, saveNow } = useWikiDraft<Draft>(
    DRAFT_KEY,
    result || isBlank(formData) ? null : { ...toDraft(formData), ...(reattach && !formData.imageBase64 ? { reattach } : {}) },
    formData.imageBase64 ? "Your text is kept in this browser, but not the picture. Leave anyway?" : null,
  )

  const setField = (key: string, value: string) => {
    setFormData((prev) => ({ ...prev, [key]: value }))
  }


  const turnstile = useTurnstile(Boolean(step === TOTAL_STEPS))
  const turnstileToken = turnstile.token

  const handleSubmit = async () => {
    if (!turnstileToken) {
      setError("Please complete the CAPTCHA before submitting.")
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      // Clean survey answers by stripping the "__other__:" prefix
      const cleanedFormData = { ...formData }
      ALL_QUESTIONS.forEach((q) => {
        const val = cleanedFormData[q.key]
        if (val?.startsWith("__other__:")) {
          cleanedFormData[q.key] = val.replace("__other__:", "").trim()
        }
      })

      // Don't send the local data-URL preview as imageUrl — the server derives the final URL
      const payload = {
        ...cleanedFormData,
        imageUrl: formData.imageBase64 ? "" : formData.imageUrl,
        turnstileToken,
      }
      const data = await apiPost<{ prUrl?: string }>("/api/submit", payload)
      if (data.prUrl) setResult({ prUrl: data.prUrl })
    } catch (e) {
      setError(apiErrorMessage(e, "Submission failed. Please try again."))
      turnstile.reset()
    } finally {
      setSubmitting(false)
    }
  }

  const answeredCount = ALL_QUESTIONS.filter((q) => {
    const val = formData[q.key]
    if (!val) return false
    // Prefix only (selected "Other" but haven't typed yet)
    if (val === "__other__:") return false
    return true
  }).length

  // ── Success state ──
  if (result) {
    return (
      <div className="wiki-form-page">
        <div className="wiki-form-terminal-box">
          <p className="wiki-form-prompt">{">"} submission received.</p>
          <p className="wiki-form-prompt">{">"} pull request opened.</p>
          <p className="wiki-form-prompt wiki-form-success">{">"} status: pending review.</p>
          <p style={{ marginTop: "2rem" }}>
            Your profile has been submitted for review.{" "}
            <a
              href={result.prUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="wiki-form-link"
            >
              View pull request →
            </a>
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="wiki-form-page">
      <h1 className="wiki-form-heading">Submit Your Profile</h1>
      <p className="wiki-form-subheading">
        Fill in your details, answer as many survey questions as you like, and optionally write a page body. All questions are optional except name and username.
      </p>

      {/* Step indicator */}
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

      {/* Step 1 — Basic Info */}
      {step === 1 && (
        <div className="wiki-form-section">
          <div className="wiki-form-field" style={{ marginBottom: "1rem" }}>
            <label className="wiki-form-label">Have a saved draft?</label>
            <button
              className="wiki-form-btn wiki-form-btn-secondary"
              type="button"
              onClick={() => uploadDraftRef.current?.click()}
            >
              Upload Draft
            </button>
            <input
              ref={uploadDraftRef}
              type="file"
              accept="application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                const reader = new FileReader()
                reader.onload = (ev) => {
                  try {
                    const parsed: unknown = JSON.parse(ev.target?.result as string)
                    if (!parsed || typeof parsed !== "object") throw new Error("not a draft")
                    const { form, reattach } = fromDraft(parsed as Draft)
                    setFormData(form)
                    setReattach(reattach)
                    setError(null)
                    // Straight to the end, unless there's a picture to put back first.
                    setStep(reattach ? 1 : 4)
                  } catch { setError("Invalid draft file.") }
                }
                reader.readAsText(file)
                e.target.value = ""
              }}
            />
            {error && <span className="wiki-form-upload-error">{error}</span>}
          </div>
          <div className="wiki-form-field">
            <label className="wiki-form-label" htmlFor="name">Name <span className="wiki-form-required">*</span></label>
            <input
              id="name"
              name="name"
              className="wiki-form-input"
              type="text"
              value={formData.name}
              onChange={(e) => setField("name", e.target.value)}
              placeholder="Your display name"
              autoComplete="name"
            />
          </div>

          <div className="wiki-form-field">
            <label className="wiki-form-label" htmlFor="username">Discord Username <span className="wiki-form-required">*</span></label>
            <input
              id="username"
              name="username"
              className="wiki-form-input"
              type="text"
              value={formData.username}
              onChange={(e) => setField("username", e.target.value)}
              placeholder="yourhandle"
              autoComplete="username"
            />
          </div>

          <div className="wiki-form-field">
            <label className="wiki-form-label" htmlFor="pronouns">Pronouns</label>
            <input
              id="pronouns"
              name="pronouns"
              className="wiki-form-input"
              type="text"
              value={formData.pronouns}
              onChange={(e) => setField("pronouns", e.target.value)}
              placeholder="e.g. they/them"
              autoComplete="off"
            />
          </div>

          {reattach && (
            <p className="wiki-form-error" role="status">
              {">"} Drafts don't keep uploaded pictures. Attach {reattach} again below, or{" "}
              <button type="button" className="wiki-form-image-clear" onClick={() => setReattach("")}>go without</button>
            </p>
          )}
          <ImageUploadField
            imageUrl={formData.imageUrl}
            imageBase64={formData.imageBase64}
            imageFilename={formData.imageFilename}
            onUrlChange={(url) => { setField("imageUrl", url); setReattach("") }}
            onUpload={(base64, filename, previewUrl) => {
              setReattach("")
              setFormData((prev) => ({
                ...prev,
                imageBase64: base64,
                imageFilename: filename,
                imageUrl: previewUrl, // local preview; server will replace with committed URL
              }))
            }}
            onClear={() => setFormData((prev) => ({
              ...prev,
              imageBase64: "",
              imageFilename: "",
              imageUrl: "",
            }))}
          />

          <div className="wiki-form-field">
            <label className="wiki-form-label" htmlFor="tradition">Tradition</label>
            <select
              id="tradition"
              className="wiki-form-select"
              value={formData.tradition}
              onChange={(e) => setField("tradition", e.target.value)}
            >
              <option value="">— select —</option>
              <option value="Analytic">Analytic</option>
              <option value="Continental">Continental</option>
              <option value="Other">Other</option>
              <option value="Prefer not to say">Prefer not to say</option>
            </select>
          </div>

          <div className="wiki-form-field">
            <label className="wiki-form-label" htmlFor="aos">Areas of Specialization</label>
            <textarea
              id="aos"
              className="wiki-form-textarea"
              value={formData.aos}
              onChange={(e) => setField("aos", e.target.value)}
              placeholder="e.g. Epistemology, Meta-ethics, Phil. of Mind"
              rows={2}
            />
          </div>

          <div className="wiki-form-field">
            <label className="wiki-form-label" htmlFor="influences">Influences</label>
            <textarea
              id="influences"
              className="wiki-form-textarea"
              value={formData.influences}
              onChange={(e) => setField("influences", e.target.value)}
              placeholder="e.g. Aristotle, Hume, Kant, Wittgenstein, Lewis"
              rows={2}
            />
          </div>

          <div className="wiki-form-actions">
            <button
              className="wiki-form-btn"
              type="button"
              disabled={!formData.name.trim() || !formData.username.trim()}
              onClick={() => setStep(2)}
            >
              Next: Survey →
            </button>
          </div>
        </div>
      )}

      {/* Step 2 — Survey */}
      {step === 2 && (
        <div>
          <p className="wiki-form-hint">All questions are optional. Select "Other…" to write a custom position.</p>
          <SurveySection
            title="Metaphysics & Epistemology"
            questions={METAPHYSICS_QUESTIONS}
            formData={formData}
            onChange={setField}
          />
          <SurveySection
            title="Value Theory (Ethics, Politics, & Aesthetics)"
            questions={VALUE_QUESTIONS}
            formData={formData}
            onChange={setField}
          />
          <SurveySection
            title="Logic, Language, & Science"
            questions={LOGIC_QUESTIONS}
            formData={formData}
            onChange={setField}
          />
          <SurveySection
            title="Metaphilosophy & Religion"
            questions={METAPHILOSOPHY_QUESTIONS}
            formData={formData}
            onChange={setField}
          />

          <div className="wiki-form-field" style={{ marginTop: "1.5rem" }}>
            <label className="wiki-form-label" htmlFor="additionalNotes">Additional Notes / Nuance</label>
            <textarea
              id="additionalNotes"
              className="wiki-form-textarea"
              value={formData.additionalNotes}
              onChange={(e) => setField("additionalNotes", e.target.value)}
              placeholder="Explain nuances, qualifications, or combinations of positions…"
              rows={4}
            />
          </div>

          <div className="wiki-form-actions">
            <button className="wiki-form-btn wiki-form-btn-secondary" type="button" onClick={() => setStep(1)}>
              ← Back
            </button>
            <button className="wiki-form-btn" type="button" onClick={() => setStep(3)}>
              Next: Page Content →
            </button>
          </div>
        </div>
      )}

      {/* Step 3 — Page Body (Markdown editor) */}
      {step === 3 && (
        <div>
          <p className="wiki-form-hint">
            Write the body of your wiki page in{" "}
            <a href="https://www.markdownguide.org/getting-started/" target="_blank" rel="noopener noreferrer" className="wiki-form-link">
              Markdown
            </a>
            . Elaborate on your views, share reading, write a bio. Images, headings, links, blockquotes, and MDX components are all supported. Completely optional.
          </p>
          <MarkdownEditor
            value={formData.bodyContent}
            onChange={(v) => setField("bodyContent", v)}
          />
          <div className="wiki-form-actions">
            <button className="wiki-form-btn wiki-form-btn-secondary" type="button" onClick={() => setStep(2)}>
              ← Back
            </button>
            <button className="wiki-form-btn" type="button" onClick={() => setStep(4)}>
              Next: Review →
            </button>
          </div>
        </div>
      )}

      {/* Step 4 — Review + Submit */}
      {step === 4 && (
        <div>
          <div className="wiki-form-review">
            <div className="wiki-form-terminal-box">
              <p className="wiki-form-prompt">{">"} name: <span className="wiki-form-value">{formData.name}</span></p>
              <p className="wiki-form-prompt">{">"} username: <span className="wiki-form-value">{formData.username}</span></p>
              {formData.pronouns && <p className="wiki-form-prompt">{">"} pronouns: <span className="wiki-form-value">{formData.pronouns}</span></p>}
              {formData.tradition && <p className="wiki-form-prompt">{">"} tradition: <span className="wiki-form-value">{formData.tradition}</span></p>}
              {formData.aos && <p className="wiki-form-prompt">{">"} aos: <span className="wiki-form-value">{formData.aos}</span></p>}
              {formData.influences && <p className="wiki-form-prompt">{">"} influences: <span className="wiki-form-value">{formData.influences}</span></p>}
              <p className="wiki-form-prompt">
                {">"} survey answers:{" "}
                <span className="wiki-form-value">{answeredCount} / {ALL_QUESTIONS.length}</span>
              </p>
              {formData.bodyContent && (
                <p className="wiki-form-prompt">
                  {">"} page body:{" "}
                  <span className="wiki-form-value">
                    {formData.bodyContent.split(/\s+/).filter(Boolean).length} words
                  </span>
                </p>
              )}
            </div>
          </div>

          {/* Cloudflare Turnstile */}
          <div className="wiki-form-turnstile">
            <div ref={turnstile.containerRef} />
          </div>

          {error && (
            <div className="wiki-form-error">
              {">"} error: {error}
            </div>
          )}

          {reattach && (
            <div className="wiki-form-error">
              {">"} This draft had a picture ({reattach}) that isn't attached. Add it again in Basic Info, or it goes without one.
            </div>
          )}
          {draftFailed && (
            <div className="wiki-form-error">
              {">"} This browser couldn't save the draft. Use Download Draft to keep a copy.
            </div>
          )}

          <div className="wiki-form-actions" style={{ flexWrap: "wrap", gap: "0.5rem" }}>
            <button className="wiki-form-btn wiki-form-btn-secondary" type="button" onClick={() => setStep(3)}>
              ← Back
            </button>
            <button
              className="wiki-form-btn wiki-form-btn-secondary"
              type="button"
              onClick={() => { if (!saveNow()) return; setDraftSaved(true); setTimeout(() => setDraftSaved(false), 2000) }}
            >
              {draftSaved ? "Saved ✓" : "Save Draft"}
            </button>
            <button
              className="wiki-form-btn wiki-form-btn-secondary"
              type="button"
              onClick={() => downloadDraft(formData)}
            >
              Download Draft
            </button>
            <button
              className="wiki-form-btn"
              type="button"
              onClick={handleSubmit}
              disabled={submitting || !turnstileToken}
            >
              {submitting ? "Submitting…" : "Submit Profile"}
            </button>
          </div>

          <p className="wiki-form-hint">
            Your answers are kept in this browser as you type. Submissions are reviewed before publishing. A pull request will be opened in the repo.
          </p>
        </div>
      )}
    </div>
  )
}

// Route-level wrapper (keeps the existing named export for router.tsx)
export function WikiSubmitPage() {
  return <WikiSubmitForm />
}
