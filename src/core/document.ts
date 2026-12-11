/**
 * The document: everything about a model that persists. The canvas is drawn from it, and every edit
 * is an action (see actions.ts) that returns a new document. Nothing here knows about React or React Flow.
 *
 * - model: the financial model itself (what the engine and Excel import work with). No positions.
 * - layout: where each node sits on the canvas.
 * - notes, texts: annotations on the canvas, beside the model rather than part of it.
 */

export type Position = { x: number; y: number }

/** How a number is shown. Percentages are stored as fractions (12% is 0.12). */
export type NumberUnit = 'dollar' | 'percent'

/** What a node holds. A new node has no kind until the user picks one; after that it's fixed. */
export type NodeKind = 'number' | 'toggle' | 'text'

export type NodeValue =
  | { kind: null; value: null }
  /**
   * A number is typed in (`value`, `unit`) or calculated from a `formula`, e.g. "=[[revenue]] - [[costs]]"
   * with node ids in [[ ]]. A formula node's value and unit aren't stored: the engine works them out.
   */
  | { kind: 'number'; value: number | null; unit?: NumberUnit; formula?: string }
  | { kind: 'toggle'; value: boolean | null }
  | { kind: 'text'; value: string }

/** A node in the model: Profit, Revenue, "Is the Europe deal happening", … */
export type Node = { id: string; label: string } & NodeValue

/** An arrow in the model: `from` drives `to` (Revenue → Profit). */
export type Edge = { id: string; from: string; to: string }

export type NoteColor = 'yellow' | 'blue' | 'green' | 'red' | 'pink'

export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

/** Where a note's minimized half sits: free on the canvas, on a corner of a node, or along an edge. */
export type NoteAttachment =
  | { kind: 'free' }
  | { kind: 'node'; nodeId: string; corner: Corner }
  /** t: how far along the arrow, 0 = driver end, 1 = arrowhead. */
  | { kind: 'edge'; edgeId: string; t: number }

export type Note = {
  id: string
  /** Shown on the minimized note; always 1, 2, 3… with no gaps. Links use the id, never the number. */
  number: number
  title: string
  text: string
  color: NoteColor
  expanded: boolean
  attachment: NoteAttachment
  /** Where the minimized note sits while free (top-left corner). Where it sits while attached is worked out from what it's attached to. */
  position: Position
  /** Where the expanded note sits, independent of the minimized note. */
  expandedPosition: Position
}

/** Free text on the canvas, e.g. a title like "Instacart Operating Model". */
export type TextBlock = { id: string; text: string; position: Position }

export type Document = {
  model: {
    nodes: Record<string, Node>
    edges: Record<string, Edge>
  }
  layout: Record<string, Position>
  notes: Record<string, Note>
  texts: Record<string, TextBlock>
}

export function emptyDocument(): Document {
  return { model: { nodes: {}, edges: {} }, layout: {}, notes: {}, texts: {} }
}
