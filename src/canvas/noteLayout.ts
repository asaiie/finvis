/**
 * Where minimized notes sit on the canvas, and what a dropped note attaches to.
 * The document stores only what a note is attached to ("Revenue, top-left"); its position is worked
 * out here, from where nodes are drawn and how big they are.
 */
import type { Corner, Document, Note, NoteAttachment, Position } from '../core/document'
import { modelEdge, modelEdges } from '../core/graph'
import { projectOntoSegment, rectBorderToBorder, type Rect } from './geometry'

/** Size of a minimized note, in px. */
export const MINIMIZED_NOTE_SIZE = 24
const GAP = 6 // between minimized notes on the same corner or spot
const STEP = MINIMIZED_NOTE_SIZE + GAP
const NODE_DROP_TOLERANCE = 8 // a note this close to a node's border still counts as on it
const EDGE_DROP_DISTANCE = 12 // a note this close to an arrow's line counts as on it
const EDGE_STOPS = [0.25, 0.5, 0.75] // where along an arrow a note can sit

/** Where a node is drawn (canvas coordinates and size), or undefined if it doesn't exist. */
export type RectOf = (nodeId: string) => Rect | undefined

/** The two ends of an edge's arrow as drawn (border to border). */
function arrowEnds(doc: Document, edgeId: string, rectOf: RectOf): { a: Position; b: Position } | undefined {
  const d = modelEdge(doc, edgeId)
  const from = d && rectOf(d.from)
  const to = d && rectOf(d.to)
  if (!from || !to) return undefined
  const s = rectBorderToBorder(from, to)
  return { a: { x: s.sourceX, y: s.sourceY }, b: { x: s.targetX, y: s.targetY } }
}

/**
 * Top-left position of every minimized note.
 * - Free: where it was put.
 * - On a node: on that corner; several on one corner line up along that side, inward from the
 *   corner, in number order left to right.
 * - On an arrow: at its stop along the line; several at one stop line up along the line.
 * A note whose node or arrow can't be found stays at its free position.
 */
export function minimizedNotePositions(doc: Document, rectOf: RectOf): Record<string, Position> {
  const positions: Record<string, Position> = {}
  const groups = new Map<string, Note[]>()
  for (const n of Object.values(doc.notes)) {
    const a = n.attachment
    const key = a.kind === 'node' ? `n:${a.nodeId}:${a.corner}` : a.kind === 'edge' ? `e:${a.edgeId}:${a.t}` : undefined
    if (key) groups.set(key, [...(groups.get(key) ?? []), n])
    positions[n.id] = n.position
  }

  for (const notes of groups.values()) {
    notes.sort((a, b) => a.number - b.number)
    const a = notes[0].attachment
    if (a.kind === 'node') {
      const r = rectOf(a.nodeId)
      if (!r) continue
      const right = a.corner.endsWith('right')
      const bottom = a.corner.startsWith('bottom')
      notes.forEach((note, i) => {
        const fromCorner = right ? notes.length - 1 - i : i
        positions[note.id] = {
          x: r.x + (right ? r.width : 0) - MINIMIZED_NOTE_SIZE / 2 + (right ? -1 : 1) * fromCorner * STEP,
          y: r.y + (bottom ? r.height : 0) - MINIMIZED_NOTE_SIZE / 2,
        }
      })
    } else if (a.kind === 'edge') {
      const ends = arrowEnds(doc, a.edgeId, rectOf)
      if (!ends) continue
      const { a: p, b: q } = ends
      const length = Math.hypot(q.x - p.x, q.y - p.y) || 1
      const u = { x: (q.x - p.x) / length, y: (q.y - p.y) / length }
      notes.forEach((note, i) => {
        const along = (i - (notes.length - 1) / 2) * STEP
        positions[note.id] = {
          x: p.x + (q.x - p.x) * a.t + u.x * along - MINIMIZED_NOTE_SIZE / 2,
          y: p.y + (q.y - p.y) * a.t + u.y * along - MINIMIZED_NOTE_SIZE / 2,
        }
      })
    }
  }
  return positions
}

/**
 * What a minimized note whose centre is at `point` would attach to if dropped there: a node
 * (and its nearest corner), else an arrow (and the nearest stop along it), else nothing (free).
 * Nodes win over arrows.
 */
export function findAttachment(point: Position, doc: Document, rectOf: RectOf): NoteAttachment {
  for (const id of Object.keys(doc.model.nodes)) {
    const r = rectOf(id)
    if (!r) continue
    const t = NODE_DROP_TOLERANCE
    if (point.x >= r.x - t && point.x <= r.x + r.width + t && point.y >= r.y - t && point.y <= r.y + r.height + t) {
      const top = point.y < r.y + r.height / 2
      const left = point.x < r.x + r.width / 2
      const corner: Corner = `${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}`
      return { kind: 'node', nodeId: id, corner }
    }
  }

  let best: { id: string; t: number; distance: number } | undefined
  for (const { id } of modelEdges(doc)) {
    const ends = arrowEnds(doc, id, rectOf)
    if (!ends) continue
    const { t, distance } = projectOntoSegment(point, ends.a, ends.b)
    if (distance <= EDGE_DROP_DISTANCE && (!best || distance < best.distance)) best = { id, t, distance }
  }
  if (!best) return { kind: 'free' }
  const along = best.t
  const t = EDGE_STOPS.reduce((x, y) => (Math.abs(y - along) < Math.abs(x - along) ? y : x))
  return { kind: 'edge', edgeId: best.id, t }
}

/** The id of what an attachment points to (for highlighting it), if anything. */
export function attachmentTargetId(a: NoteAttachment): string | undefined {
  return a.kind === 'node' ? a.nodeId : a.kind === 'edge' ? a.edgeId : undefined
}
