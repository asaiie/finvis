import type { NodeProps } from '@xyflow/react'
import { EditableText } from './EditableText'
import { setText } from '../core/actions'
import { dispatch } from '../core/store'
import type { TextNodeType } from '../canvas/toFlow'

/** Free text on the canvas, e.g. a title like "Instacart Operating Model". Not part of the model: no edges, no notes. */
export function TextNode({ id, data, selected }: NodeProps<TextNodeType>) {
  return (
    <div className={`text-node${selected ? ' is-selected' : ''}`}>
      <EditableText
        className="text-node__text"
        display={data.text}
        placeholder="Text"
        initial={data.text}
        multiline
        links={{ selfId: id }}
        onCommit={(text) => dispatch(setText, id, text.trim())}
      />
    </div>
  )
}
