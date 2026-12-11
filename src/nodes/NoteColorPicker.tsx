import { NodeToolbar } from '@xyflow/react'
import type { NoteColor } from '../core/document'
import { updateNote } from '../core/actions'
import { dispatch } from '../core/store'

const COLORS: { color: NoteColor; label: string }[] = [
  { color: 'yellow', label: 'Yellow' },
  { color: 'blue', label: 'Blue' },
  { color: 'green', label: 'Green' },
  { color: 'red', label: 'Red' },
  { color: 'pink', label: 'Pink' },
]

/**
 * Colour swatches floating above a note (minimized or expanded) while it's the only selected item.
 * Both halves show the same note, so they change together.
 */
export function NoteColorPicker({ noteId, color }: { noteId: string; color: NoteColor }) {
  return (
    <NodeToolbar offset={8}>
      <div className="color-picker" role="radiogroup" aria-label="Note colour">
        {COLORS.map((c) => (
          <button
            key={c.color}
            type="button"
            role="radio"
            aria-checked={color === c.color}
            aria-label={c.label}
            title={c.label}
            className={`color-picker__swatch note-color--${c.color}${color === c.color ? ' is-on' : ''}`}
            onClick={() => dispatch(updateNote, noteId, { color: c.color })}
          />
        ))}
      </div>
    </NodeToolbar>
  )
}
