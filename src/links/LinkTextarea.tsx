import { useRef, useState, type KeyboardEvent, type TextareaHTMLAttributes } from 'react'
import { getDocument } from '../core/store'
import { isUrl, linkTargets, openLinkQuery, type LinkPick, type LinkTarget } from './links'

const MAX_RESULTS = 8

type LinkTextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string
  onValueChange: (value: string) => void
  /** Called when a link is inserted from the menu, so the edit can save it as that exact target. */
  onPick: (pick: LinkPick) => void
  /** The node being edited, left out of the menu. */
  selfId: string
  /** Offer only nodes, not notes (for formulas). */
  nodesOnly?: boolean
}

/** A textarea where typing [[ opens a menu of nodes and notes to link to. */
export function LinkTextarea({ value, onValueChange, onPick, selfId, nodesOnly, onKeyDown, ...rest }: LinkTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const [active, setActive] = useState(0)
  const [dismissedAt, setDismissedAt] = useState<number | null>(null)

  const open = caret === null ? undefined : openLinkQuery(value, caret)
  const showMenu = open !== undefined && dismissedAt !== open.start
  const matches: LinkTarget[] = showMenu
    ? linkTargets(getDocument(), { nodesOnly })
        .filter((t) => t.id !== selfId && t.name.toLowerCase().includes(open.query.trim().toLowerCase()))
        .slice(0, MAX_RESULTS)
    : []
  const activeIndex = Math.min(active, Math.max(0, matches.length - 1))

  const trackCaret = () => {
    setCaret(ref.current?.selectionStart ?? null)
    setActive(0)
  }

  const pick = (target: LinkTarget) => {
    if (!open) return
    const inserted = `[[${target.name}]]`
    const next = value.slice(0, open.start) + inserted + value.slice(open.end)
    const after = open.start + inserted.length
    onValueChange(next)
    onPick({ name: target.name, id: target.id })
    setCaret(after)
    requestAnimationFrame(() => ref.current?.setSelectionRange(after, after))
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (showMenu) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        setActive((activeIndex + step + matches.length) % Math.max(1, matches.length))
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && matches.length > 0) {
        e.preventDefault()
        pick(matches[activeIndex])
        return
      }
      if (e.key === 'Escape') {
        // Close the menu only; a second Escape cancels the edit.
        e.preventDefault()
        e.stopPropagation()
        setDismissedAt(open.start)
        return
      }
    }
    onKeyDown?.(e)
  }

  return (
    <div className="link-field">
      <textarea
        ref={ref}
        {...rest}
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value)
          setCaret(e.target.selectionStart)
          setActive(0)
        }}
        onSelect={trackCaret}
        onKeyDown={handleKeyDown}
        onPaste={(e) => {
          // Pasting a URL over selected text links that text: [selected text](url).
          const el = e.currentTarget
          const url = e.clipboardData.getData('text/plain').trim()
          const { selectionStart: from, selectionEnd: to } = el
          const selected = value.slice(from, to)
          if (from === to || !isUrl(url) || /[\n[\]]/.test(selected)) return
          e.preventDefault()
          const inserted = `[${selected}](${url})`
          onValueChange(value.slice(0, from) + inserted + value.slice(to))
          const after = from + inserted.length
          setCaret(after)
          requestAnimationFrame(() => ref.current?.setSelectionRange(after, after))
        }}
      />
      {showMenu && (
        <ul className="link-menu nodrag nowheel" role="listbox" aria-label="Link to">
          {matches.length === 0 && <li className="link-menu__empty">No matches</li>}
          {matches.map((t, i) => (
            <li
              key={t.id}
              role="option"
              aria-selected={i === activeIndex}
              className={`link-menu__item${i === activeIndex ? ' is-active' : ''}`}
              // Keep focus in the textarea, so picking doesn't end the edit.
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(t)}
            >
              <span className="link-menu__kind">{t.kind === 'node' ? 'Node' : 'Note'}</span>
              <span className="link-menu__name">{t.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
