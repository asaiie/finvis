import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Document, Node } from './core/document'
import { computeValues, describeError } from './core/engine'
import { formatCalculated, formatNumber } from './core/numbers'
import { filterOutline, outlineOf, type OutlineItem } from './core/outline'
import { useDocument } from './core/store'
import { useJumpTo } from './links/jump'
import { splitLinks } from './links/links'

const nameOf = (n: Node | undefined) => n?.label || 'Untitled node'

/** A node's value on one line, as the node shows it. */
function valueOf(doc: Document, n: Node): { text: string; look?: 'input' | 'error' | 'words' } {
  switch (n.kind) {
    case null:
      return { text: '' }
    case 'toggle':
      return { text: n.value === null ? '' : n.value ? 'Yes' : 'No', look: 'input' }
    case 'text':
      return {
        text: splitLinks(n.value)
          .map((p) => (typeof p === 'string' ? p : p.kind === 'external' ? p.text : nameOf(doc.model.nodes[p.id])))
          .join(''),
        look: 'words',
      }
    case 'number': {
      if (n.formula === undefined) return { text: n.value === null ? '' : formatNumber(n.value, n.unit), look: 'input' }
      const r = computeValues(doc)[n.id]
      if (!r) return { text: '' }
      return r.ok ? { text: formatCalculated(r.value, r.unit) } : { text: describeError(r.error, doc).short, look: 'error' }
    }
  }
}

/** Where the first of `terms` (lower case) is in a text, or -1. */
const firstMatch = (text: string, terms: string[]) =>
  terms.map((t) => text.toLowerCase().indexOf(t)).filter((i) => i !== -1).reduce((a, b) => (a === -1 ? b : Math.min(a, b)), -1)

/** The text with every place a term appears marked. */
function marked(text: string, terms: string[]): ReactNode {
  if (!terms.length) return text
  const any = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi')
  return text.split(any).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part))
}

/** A long text, started just before the first match so it isn't cut off before it. */
function fromMatch(text: string, terms: string[]): string {
  const at = firstMatch(text, terms)
  if (at < 8) return text
  const start = text.lastIndexOf(' ', at - 1) + 1
  return start ? `…${text.slice(start)}` : text
}

/**
 * Beside the canvas: every node, nested under what it drives. Clicking a name goes to it on the canvas;
 * selecting a node on the canvas shows it here. For reading and getting around: editing is on the canvas.
 */
export const OutlinePanel = memo(function OutlinePanel({ selected, onClose }: { selected: ReadonlySet<string>; onClose: () => void }) {
  const doc = useDocument((s) => s.doc)
  const jumpTo = useJumpTo()
  const outline = useMemo(() => outlineOf(doc), [doc])
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const list = useRef<HTMLDivElement>(null)

  // Searching: nodes whose name, or text if that's what they hold, has every word typed. Branches open to show
  // them; folding one then lasts until the search changes and leaves the full list as it was.
  const [query, setQuery] = useState('')
  const [foldedInSearch, setFoldedInSearch] = useState<ReadonlySet<string>>(new Set())
  const terms = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query])
  const results = useMemo(() => {
    if (!terms.length) return undefined
    return filterOutline(outline, (id) => {
      const node = doc.model.nodes[id]
      const text = `${nameOf(node)}\n${node.kind === 'text' ? valueOf(doc, node).text : ''}`.toLowerCase()
      return terms.every((t) => text.includes(t))
    })
  }, [outline, doc, terms])
  const search = (text: string) => {
    setQuery(text)
    setFoldedInSearch(new Set())
    // Back to the full list: to the selected node, if there is one.
    if (!text.trim() && shown) requestAnimationFrame(() => scrollTo(shown))
  }

  /** Opens every branch above a node, so its full row shows. */
  const unfoldTo = (id: string) =>
    setFolded((prev) => {
      const next = new Set(prev)
      for (let at = outline.parents.get(id); at !== undefined; at = outline.parents.get(at)) next.delete(at)
      return next.size === prev.size ? prev : next
    })
  const scrollTo = (id: string) => list.current?.querySelector(`[data-node="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' })

  // When one node is selected on the canvas, show it here. Only when the selection changes, so a branch can
  // still be folded while something in it is selected.
  const ids = [...selected].filter((id) => doc.model.nodes[id])
  const only = ids.length === 1 ? ids[0] : undefined
  const [shown, setShown] = useState<string>()
  if (only !== shown) {
    setShown(only)
    if (only) unfoldTo(only)
  }
  useEffect(() => {
    if (shown) scrollTo(shown)
  }, [shown])

  const go = (id: string) => {
    unfoldTo(id)
    jumpTo(id)
    requestAnimationFrame(() => scrollTo(id)) // once the branches above it have opened
  }

  /** Enter goes to the first match, then the next each time; with Shift, the one before. */
  const goToMatch = (step: 1 | -1) => {
    const matches = results?.matches ?? []
    if (!matches.length) return
    const at = shown === undefined ? -1 : matches.indexOf(shown)
    go(at === -1 ? matches[step === 1 ? 0 : matches.length - 1] : matches[(at + step + matches.length) % matches.length])
  }

  const foldedNow = results ? foldedInSearch : folded
  const toggleFold = (id: string) =>
    (results ? setFoldedInSearch : setFolded)((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const withDrivers = (items: OutlineItem[]): string[] => items.flatMap((i) => (i.children.length ? [i.id, ...withDrivers(i.children)] : []))
  const branches = withDrivers(outline.items)
  const allFolded = branches.length > 0 && branches.every((id) => folded.has(id))

  const { items, loose } = results ?? outline
  const rows = (items: OutlineItem[]) => (
    <ul className="outline__list">
      {items.map((item) => {
        const node = doc.model.nodes[item.id]
        const name = nameOf(node)
        const value = valueOf(doc, node)
        const open = !foldedNow.has(item.id)
        const hasDrivers = item.children.length > 0
        return (
          <li key={item.id}>
            {/* Clicking anywhere on the row but the name folds or unfolds it. The arrow is a button so the keyboard can too. */}
            <div
              className={`outline__row${selected.has(item.id) ? ' is-selected' : ''}${hasDrivers ? ' is-branch' : ''}`}
              data-node={item.link ? undefined : item.id}
              onClick={hasDrivers ? () => toggleFold(item.id) : undefined}
            >
              {hasDrivers ? (
                <button
                  type="button"
                  className="outline__fold"
                  aria-expanded={open}
                  aria-label={`${open ? 'Fold' : 'Unfold'} ${name}`}
                >
                  <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" style={{ transform: open ? 'rotate(90deg)' : undefined }}>
                    <path d="M3.5 2 L6.5 5 L3.5 8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              ) : (
                <span className="outline__fold" />
              )}
              <button
                type="button"
                className="outline__link"
                title={[name, value.text, item.link ? 'Nested in full elsewhere in this list' : ''].filter(Boolean).join('\n')}
                onClick={(e) => {
                  e.stopPropagation()
                  go(item.id)
                }}
              >
                <span className="outline__name">{marked(name, terms)}</span>
                {item.link && (
                  <span className="outline__elsewhere" aria-label="(nested in full elsewhere)">
                    ↗
                  </span>
                )}
              </button>
              <span className={`outline__value${value.look ? ` is-${value.look}` : ''}`} title={value.text}>
                {value.look === 'words' ? marked(fromMatch(value.text, terms), terms) : value.text}
              </span>
            </div>
            {open && hasDrivers && rows(item.children)}
          </li>
        )
      })}
    </ul>
  )

  return (
    <aside className="outline" aria-label="Outline">
      <div className="outline__header">
        <h2 className="outline__title">Outline</h2>
        {branches.length > 0 && !results && (
          <button type="button" className="outline__all" onClick={() => setFolded(allFolded ? new Set() : new Set(branches))}>
            {allFolded ? 'Expand all' : 'Collapse all'}
          </button>
        )}
        <button type="button" className="outline__close" aria-label="Close outline" title="Close outline" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="outline__search">
        <input
          type="text"
          placeholder="Search nodes"
          aria-label="Search nodes"
          value={query}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') goToMatch(e.shiftKey ? -1 : 1)
            else if (e.key === 'Escape') search('')
          }}
        />
        {results && (
          <span className="outline__count" role="status">
            {results.matches.length === 1 ? '1 match' : `${results.matches.length} matches`}
          </span>
        )}
        {query && (
          <button type="button" aria-label="Clear search" title="Clear search" onClick={() => search('')}>
            ×
          </button>
        )}
      </div>
      <div ref={list} className="outline__body">
        {rows(items)}
        {loose.length > 0 && (
          <>
            <h3 className="outline__group">Not connected</h3>
            {rows(loose.map((id) => ({ id, link: false, children: [] })))}
          </>
        )}
        {items.length + loose.length === 0 && <p className="outline__empty">{results ? `No nodes match “${query.trim()}”` : 'No nodes yet'}</p>}
      </div>
    </aside>
  )
})
