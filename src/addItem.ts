import type { NoteAttachment, Position } from './core/document'
import { addNote, addText, addNode } from './core/actions'
import { dispatch, getDocument } from './core/store'
import { MINIMIZED_NOTE_SIZE } from './canvas/noteLayout'
import { FALLBACK_NODE_SIZE } from './canvas/toFlow'

export type ItemKind = 'node' | 'note' | 'text'

/** Drag-and-drop types for sidebar items. The kind is in the type itself, so it can be read during dragover. */
export const dragType = (kind: ItemKind) => `application/x-finvis-${kind}`
export const draggedKind = (types: readonly string[]): ItemKind | undefined =>
  (['node', 'note', 'text'] as const).find((kind) => types.includes(dragType(kind)))

// Approximate size of a new item, so it appears centred on the point it was added at.
export const NEW_ITEM_SIZE: Record<ItemKind, { width: number; height: number }> = {
  node: FALLBACK_NODE_SIZE,
  note: { width: MINIMIZED_NOTE_SIZE, height: MINIMIZED_NOTE_SIZE },
  text: { width: 120, height: 30 },
}

const NUDGE = 24 // how far to shift a new item if something already sits at that spot

/** Shifts `position` diagonally until no existing item of the same kind sits on that exact spot. */
function freeSpot(position: Position, taken: Position[]): Position {
  let p = position
  for (let i = 0; i < 20 && taken.some((t) => Math.abs(t.x - p.x) < NUDGE / 2 && Math.abs(t.y - p.y) < NUDGE / 2); i++) {
    p = { x: p.x + NUDGE, y: p.y + NUDGE }
  }
  return p
}

/**
 * Adds a node, note or text block centred on `centre` (canvas coordinates).
 * - clicked: nudged off any item of the same kind already at that spot.
 * - dropped: placed exactly there; a note can attach to what it was dropped on (`attachment`).
 */
export function addItem(kind: ItemKind, centre: Position, how: 'clicked' | 'dropped', attachment?: NoteAttachment): void {
  const doc = getDocument()
  const size = NEW_ITEM_SIZE[kind]
  let position = { x: centre.x - size.width / 2, y: centre.y - size.height / 2 }

  if (kind === 'node') {
    if (how === 'clicked') position = freeSpot(position, Object.values(doc.layout))
    dispatch(addNode, `node-${crypto.randomUUID()}`, position)
  } else if (kind === 'text') {
    if (how === 'clicked') position = freeSpot(position, Object.values(doc.texts).map((t) => t.position))
    dispatch(addText, `text-${crypto.randomUUID()}`, position)
  } else {
    if (how === 'clicked') {
      position = freeSpot(position, Object.values(doc.notes).filter((n) => n.attachment.kind === 'free').map((n) => n.position))
    }
    const expandedPosition = { x: position.x + MINIMIZED_NOTE_SIZE + 40, y: position.y - 20 }
    dispatch(addNote, `note-${crypto.randomUUID()}`, position, expandedPosition, attachment)
  }
}
