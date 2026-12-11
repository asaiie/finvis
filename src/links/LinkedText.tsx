import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useDocument } from '../core/store'
import type { Note, Node } from '../core/document'
import { splitLinks } from './links'
import { useJumpTo } from './jump'

const isNote = (target: Node | Note): target is Note => 'attachment' in target

// Ids the app generates (node-…, note-…). A deleted target's link shows "deleted" rather than this.
const GENERATED_ID = /^(node|note|text)-[0-9a-f-]{36}$/

/** Text with its links shown: [[internal]] links as pills that jump to their target, external links as underlined text that opens in a new tab. */
export function LinkedText({ text }: { text: string }) {
  const parts = useMemo(() => splitLinks(text), [text])
  const ids = useMemo(() => [...new Set(parts.flatMap((p) => (typeof p !== 'string' && p.kind === 'internal' ? [p.id] : [])))], [parts])
  // Each link's target, as it is now (so renaming a target renames its links). Undefined: deleted.
  const targets = useDocument(useShallow((s) => ids.map((id) => s.doc.model.nodes[id] ?? s.doc.notes[id])))
  const jumpTo = useJumpTo()

  return (
    <>
      {parts.map((part, i) => {
        if (typeof part === 'string') return part
        if (part.kind === 'external') {
          return (
            <a
              key={i}
              className="external-link nodrag"
              href={part.href}
              target="_blank"
              rel="noopener noreferrer"
              title={part.href}
              // Opening the link shouldn't also select, drag or start editing the text it sits in.
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              {part.text}
              <span className="external-link__arrow" aria-hidden="true">
                ↗
              </span>
            </a>
          )
        }
        const target = targets[ids.indexOf(part.id)]

        if (!target) {
          return (
            <span key={i} className="link-pill is-broken" title="This link's target no longer exists">
              {GENERATED_ID.test(part.id) ? 'deleted' : part.id}
            </span>
          )
        }

        const note = isNote(target)
        const name = note ? `${target.number} · ${target.title || 'Untitled note'}` : target.label || 'Untitled node'
        return (
          <button
            key={i}
            type="button"
            className={`link-pill nodrag ${note ? `link-pill--note note-color--${target.color}` : 'link-pill--node'}`}
            title={`Go to ${note ? 'note' : 'node'}: ${name}`}
            // A click jumps; it shouldn't also select, drag or start editing the text it sits in.
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              jumpTo(part.id)
            }}
          >
            {name}
          </button>
        )
      })}
    </>
  )
}
