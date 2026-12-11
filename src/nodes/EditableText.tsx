import { useEffect, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from 'react'
import { getDocument } from '../core/store'
import { fromEditable, linkTargets, toEditable, type LinkPick } from '../links/links'
import { LinkedText } from '../links/LinkedText'
import { LinkTextarea } from '../links/LinkTextarea'

// How long a rejected edit's message stays after clicking away.
const ERROR_LINGER = 2500

type EditableTextProps = {
  /** What shows while not editing. Empty ('') shows the placeholder. */
  display: ReactNode
  /** What the input starts with when editing. */
  initial: string
  /** Tooltip while not editing. */
  title?: string
  className: string
  /** Shown, greyed out, while the text is empty. */
  placeholder: string
  /** Edit in a textarea; Shift+Enter starts a new line. */
  multiline?: boolean
  /** For longer writing (multiline only): Enter starts a new line and the caret starts at the end. Clicking away saves. */
  paragraphs?: boolean
  /**
   * Allow [[links]]: typing [[ opens a menu. selfId is the node being edited, which can't link to itself.
   * nodesOnly (for formulas) leaves notes out.
   */
  links?: { selfId: string; nodesOnly?: boolean }
  /** What's wrong with the text, if it can't be saved. It's given the text as it would be saved. */
  validate?: (text: string) => string | undefined
  onCommit: (text: string) => void
}

/**
 * Shows text; double-click turns it into an input. Enter or clicking away saves, Escape cancels.
 * If the text can't be saved (see `validate`), Enter keeps the input open with the reason under it;
 * clicking away puts the old text back and shows the reason for a moment.
 */
export function EditableText({ display, initial, title, className, placeholder, multiline, paragraphs, links, validate, onCommit }: EditableTextProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState<string | undefined>(undefined)
  const cancelled = useRef(false)
  const picks = useRef<LinkPick[]>([])
  const withLinks = links !== undefined
  const targets = () => linkTargets(getDocument(), { nodesOnly: links?.nodesOnly })
  const empty = display === '' || display === null || display === undefined
  const newlineOnEnter = multiline && paragraphs

  // After a rejected edit is clicked away from, its message fades after a moment.
  useEffect(() => {
    if (editing || !error) return
    const timer = setTimeout(() => setError(undefined), ERROR_LINGER)
    return () => clearTimeout(timer)
  }, [editing, error])

  const errorLine = error && (
    <div className="editable-text__error" role="alert">
      {error}
    </div>
  )

  if (!editing) {
    return (
      <>
        <div
          className={`${className}${empty ? ' is-empty' : ''}`}
          title={title}
          onDoubleClick={(e) => {
            e.stopPropagation() // don't let the canvas zoom in on double-click
            cancelled.current = false
            setError(undefined)
            if (withLinks) {
              const editable = toEditable(initial, targets())
              picks.current = editable.picks
              setDraft(editable.text)
            } else {
              setDraft(initial)
            }
            setEditing(true)
          }}
        >
          {empty ? placeholder : withLinks && multiline && typeof display === 'string' ? <LinkedText text={display} /> : display}
        </div>
        {errorLine}
      </>
    )
  }

  const toSave = () => (withLinks ? fromEditable(draft, picks.current, targets()) : draft)

  const props = {
    autoFocus: true,
    // nodrag/nopan/nowheel: typing, selecting and scrolling text must not move the node or the canvas
    className: `${className} editable-text__input nodrag nopan nowheel`,
    placeholder,
    onFocus: (e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (newlineOnEnter) e.currentTarget.setSelectionRange(draft.length, draft.length)
      else e.currentTarget.select()
    },
    onKeyDown: (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      // One line: Enter always saves. Several lines: Shift+Enter is a new line (or Enter, with paragraphs).
      if (e.key === 'Enter' && (!multiline || (!e.shiftKey && !newlineOnEnter))) {
        e.preventDefault()
        const problem = validate?.(toSave())
        setError(problem)
        if (!problem) e.currentTarget.blur() // saves, in onBlur
      }
      if (e.key === 'Escape') {
        cancelled.current = true
        setError(undefined)
        e.currentTarget.blur()
      }
    },
    onBlur: () => {
      if (!cancelled.current) {
        const text = toSave()
        const problem = validate?.(text)
        setError(problem)
        if (!problem) onCommit(text)
      }
      setEditing(false)
    },
  }
  // Typing clears the message: it was about the text as it was.
  const change = (text: string) => {
    setDraft(text)
    setError(undefined)
  }
  const onChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value)

  const field = withLinks ? (
    <LinkTextarea
      rows={multiline ? 3 : 1}
      {...props}
      value={draft}
      onValueChange={change}
      onPick={(pick) => picks.current.push(pick)}
      selfId={links.selfId}
      nodesOnly={links.nodesOnly}
    />
  ) : multiline ? (
    <textarea rows={3} {...props} value={draft} onChange={onChange} />
  ) : (
    <input {...props} value={draft} onChange={onChange} />
  )
  return (
    <>
      {field}
      {errorLine}
    </>
  )
}
