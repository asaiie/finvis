/**
 * Document + UI state → what React Flow draws. Pure: no React, no store.
 *
 * Node ids on the canvas: a node's, note's or text block's own id; an expanded note is
 * `<note id>-expanded`. Edge ids: an arrow's id (see core/graph); the dotted line of a note is `<note id>-dotted`.
 */
import type { Edge as RFEdge, Node as RFNode } from '@xyflow/react'
import type { Document, Note, Position, TextBlock, Node } from '../core/document'
import { modelEdges } from '../core/graph'
import { minimizedNotePositions } from './noteLayout'
import type { Rect } from './geometry'

export type ModelNodeType = RFNode<Node, 'model'>
export type MinimizedNoteNodeType = RFNode<Note, 'minimizedNote'>
export type ExpandedNoteNodeType = RFNode<Note, 'expandedNote'>
export type TextNodeType = RFNode<TextBlock, 'text'>
export type FlowNode = ModelNodeType | MinimizedNoteNodeType | ExpandedNoteNodeType | TextNodeType

export const expandedNoteId = (noteId: string) => `${noteId}-expanded`
export const dottedEdgeId = (noteId: string) => `${noteId}-dotted`
const EXPANDED_SUFFIX = '-expanded'

/** The note an expanded-note node id belongs to. */
export const noteIdOfExpanded = (flowId: string) => flowId.slice(0, -EXPANDED_SUFFIX.length)
export const isExpandedNoteId = (flowId: string) => flowId.endsWith(EXPANDED_SUFFIX)

// Notes draw above the graph, minimized notes above expanded ones, and the dotted line just below both.
const EXPANDED_NOTE_Z = 1000
const MINIMIZED_NOTE_Z = EXPANDED_NOTE_Z + 1

/** Sizes to assume before React Flow has measured something. */
export const FALLBACK_NODE_SIZE = { width: 160, height: 62 }

/** What the canvas knows that the document doesn't. None of it is saved or undone. */
export type UiState = {
  /** Measured size of each node, by canvas id. */
  sizes: Record<string, { width: number; height: number }>
  /** Where nodes being dragged currently are, by canvas id; committed to the document when the drag ends. */
  dragPositions: Record<string, Position>
  selectedNodes: ReadonlySet<string>
  selectedEdges: ReadonlySet<string>
  /** The node or edge a dragged note would attach to; highlighted. */
  attachTargetId?: string
  /** Nodes flashing after a link jumped to them. */
  flashIds: ReadonlySet<string>
}

/** Where a node is drawn right now: its dragged position if it's being dragged, else its saved one. */
export function drawnNodeRect(doc: Document, ui: UiState, id: string): Rect | undefined {
  const position = ui.dragPositions[id] ?? doc.layout[id]
  if (!doc.model.nodes[id] || !position) return undefined
  return { ...position, ...(ui.sizes[id] ?? FALLBACK_NODE_SIZE) }
}

function className(ui: UiState, id: string): string | undefined {
  const classes = [ui.attachTargetId === id && 'is-attach-target', ui.flashIds.has(id) && 'is-flashing'].filter(Boolean)
  return classes.length ? classes.join(' ') : undefined
}

function common(ui: UiState, id: string, position: Position) {
  const node: { id: string; position: Position; selected: boolean; measured?: { width: number; height: number }; className?: string } = {
    id,
    position: ui.dragPositions[id] ?? position,
    selected: ui.selectedNodes.has(id),
  }
  if (ui.sizes[id]) node.measured = ui.sizes[id]
  const c = className(ui, id)
  if (c) node.className = c
  return node
}

export function toFlowNodes(doc: Document, ui: UiState): FlowNode[] {
  const nodes: FlowNode[] = []
  for (const v of Object.values(doc.model.nodes)) {
    nodes.push({ ...common(ui, v.id, doc.layout[v.id] ?? { x: 0, y: 0 }), type: 'model', data: v })
  }
  for (const t of Object.values(doc.texts)) {
    nodes.push({ ...common(ui, t.id, t.position), type: 'text', data: t })
  }
  const notePositions = minimizedNotePositions(doc, (id) => drawnNodeRect(doc, ui, id))
  for (const n of Object.values(doc.notes)) {
    const expandedId = expandedNoteId(n.id)
    nodes.push({ ...common(ui, expandedId, n.expandedPosition), type: 'expandedNote', data: n, hidden: !n.expanded, zIndex: EXPANDED_NOTE_Z })
    nodes.push({ ...common(ui, n.id, notePositions[n.id]), type: 'minimizedNote', data: n, zIndex: MINIMIZED_NOTE_Z })
  }
  return nodes
}

export function toFlowEdges(doc: Document, ui: UiState): RFEdge[] {
  const edges: RFEdge[] = []
  // Formula arrows can't be deleted on their own: edit the formula instead.
  for (const d of modelEdges(doc)) {
    const edge: RFEdge = {
      id: d.id,
      source: d.from,
      target: d.to,
      type: d.kind,
      deletable: d.kind === 'informational',
      selected: ui.selectedEdges.has(d.id),
    }
    if (ui.attachTargetId === d.id) edge.className = 'is-attach-target'
    edges.push(edge)
  }
  for (const n of Object.values(doc.notes)) {
    edges.push({
      id: dottedEdgeId(n.id),
      type: 'dotted',
      source: n.id,
      target: expandedNoteId(n.id),
      selectable: false,
      deletable: false,
      focusable: false,
      zIndex: EXPANDED_NOTE_Z - 1,
    })
  }
  return edges
}
