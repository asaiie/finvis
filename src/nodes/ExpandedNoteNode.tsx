import { Handle, Position, type NodeProps } from '@xyflow/react'
import { NoteColorPicker } from './NoteColorPicker'
import { EditableText } from './EditableText'
import { updateNote } from '../core/actions'
import { dispatch, dispatchUnrecorded } from '../core/store'
import type { ExpandedNoteNodeType } from '../canvas/toFlow'

/** A note's expanded half: title and text, placed anywhere on the canvas, independent of its minimized half. */
export function ExpandedNoteNode({ data: note, selected }: NodeProps<ExpandedNoteNodeType>) {
  const { id, number, title, text, color } = note

  return (
    <div className={`expanded-note note-color--${color}${selected ? ' is-selected' : ''}`}>
      <NoteColorPicker noteId={id} color={color} />
      {/* Anchor for the dotted line from the minimized note; not something the user connects. */}
      <Handle type="target" position={Position.Top} isConnectable={false} className="anchor-handle" />

      <div className="expanded-note__header">
        <EditableText
          className="expanded-note__title"
          display={title}
          initial={title}
          placeholder="Title"
          onCommit={(t) => dispatch(updateNote, id, { title: t.trim() })}
        />
        <button
          type="button"
          className="expanded-note__collapse nodrag"
          aria-label={`Collapse note ${number}`}
          onClick={() => dispatchUnrecorded(updateNote, id, { expanded: false })}
        >
          –
        </button>
      </div>
      {/* Double-click to edit; type [[ to link to a node or note. */}
      <EditableText
        className="expanded-note__text"
        display={text}
        initial={text}
        placeholder="Insert notes here."
        multiline
        paragraphs
        links={{ selfId: id }}
        onCommit={(t) => dispatch(updateNote, id, { text: t })}
      />
    </div>
  )
}
