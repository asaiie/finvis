import { useRef } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { NoteColorPicker } from './NoteColorPicker'
import { updateNote } from '../core/actions'
import { dispatchUnrecorded } from '../core/store'
import type { MinimizedNoteNodeType } from '../canvas/toFlow'

// A pointer that moves further than this between press and release was a drag, not a click.
const CLICK_TOLERANCE = 4

function firstLine(text: string): string {
  return text.split('\n').find((line) => line.trim() !== '')?.trim() ?? ''
}

/** A note's minimized half: a numbered circle. Click to open or close the note; hover for its title. */
export function MinimizedNoteNode({ id, data, selected }: NodeProps<MinimizedNoteNodeType>) {
  const pressedAt = useRef<{ x: number; y: number } | null>(null)
  const preview = data.title.trim() || firstLine(data.text) || 'Untitled note'

  return (
    <div className={`minimized-note note-color--${data.color}${selected ? ' is-selected' : ''}`}>
      <NoteColorPicker noteId={id} color={data.color} />
      {/* Anchor for the dotted line to the expanded note; not something the user connects. */}
      <Handle type="source" position={Position.Top} isConnectable={false} className="anchor-handle" />

      <button
        type="button"
        className="minimized-note__button"
        aria-label={`Note ${data.number}: ${preview}. ${data.expanded ? 'Collapse' : 'Expand'}`}
        aria-expanded={data.expanded}
        onPointerDown={(e) => {
          pressedAt.current = { x: e.clientX, y: e.clientY }
        }}
        onClick={(e) => {
          // The minimized note is also the handle for dragging it; only a click toggles the note.
          const start = pressedAt.current
          if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_TOLERANCE) return
          dispatchUnrecorded(updateNote, id, { expanded: !data.expanded }) // opening and closing isn't undone
        }}
      >
        {data.number}
      </button>

      {!data.expanded && (
        <div className="minimized-note__preview" role="tooltip">
          {preview}
        </div>
      )}
    </div>
  )
}
