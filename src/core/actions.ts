/**
 * Every edit to the document, as a pure function: (document, …) → new document.
 * An action that changes nothing returns the same document object, so callers can tell.
 * Ids are passed in rather than generated here, which keeps actions deterministic and testable.
 */
import type {
  Edge,
  Document,
  Note,
  NoteAttachment,
  NumberUnit,
  Position,
  Node,
  NodeKind,
  NodeValue,
} from './document'
import { emptyDocument } from './document'
import { createsCycle, formulaCreatesCycle, modelEdge, modelEdges } from './graph'

// ---------- helpers ----------

function withNode(doc: Document, id: string, update: (v: Node) => Node): Document {
  const v = doc.model.nodes[id]
  if (!v) return doc
  const next = update(v)
  if (next === v) return doc
  return { ...doc, model: { ...doc.model, nodes: { ...doc.model.nodes, [id]: next } } }
}

function withNote(doc: Document, id: string, update: (n: Note) => Note): Document {
  const n = doc.notes[id]
  if (!n) return doc
  const next = update(n)
  if (next === n) return doc
  return { ...doc, notes: { ...doc.notes, [id]: next } }
}

function samePosition(a: Position | undefined, b: Position): boolean {
  return !!a && a.x === b.x && a.y === b.y
}

/** Numbers notes 1, 2, 3… again, keeping their order. */
function renumberNotes(notes: Record<string, Note>): Record<string, Note> {
  const ordered = Object.values(notes).sort((a, b) => a.number - b.number)
  if (ordered.every((n, i) => n.number === i + 1)) return notes
  const numberOf = new Map(ordered.map((n, i) => [n.id, i + 1]))
  const next: Record<string, Note> = {}
  for (const n of Object.values(notes)) {
    const number = numberOf.get(n.id)!
    next[n.id] = n.number === number ? n : { ...n, number }
  }
  return next
}

/**
 * After an edit that changes which arrows are drawn (a formula changing), keeps notes on arrows that went away:
 * - If another arrow now goes between the same two nodes the same way, the note moves onto it, at the same spot
 *   along it. A formula arrow takes over a hand-drawn one it duplicates (and hands it back when the formula
 *   stops using that input), so the note stays put.
 * - Otherwise it's freed where it was on screen (`notePositions`, from the canvas; its last free spot if missing).
 */
function keepEdgeNotes(before: Document, after: Document, notePositions: Record<string, Position>): Document {
  if (after === before || after.model === before.model) return after
  let notes: Record<string, Note> | undefined
  for (const n of Object.values(after.notes)) {
    const a = n.attachment
    if (a.kind !== 'edge' || modelEdge(after, a.edgeId)) continue
    const old = modelEdge(before, a.edgeId)
    const replacement = old && modelEdges(after).find((e) => e.from === old.from && e.to === old.to)
    notes ??= { ...after.notes }
    notes[n.id] = replacement
      ? { ...n, attachment: { ...a, edgeId: replacement.id } }
      : { ...n, attachment: { kind: 'free' }, position: notePositions[n.id] ?? n.position }
  }
  return notes ? { ...after, notes } : after
}

// ---------- nodes ----------

export function addNode(doc: Document, id: string, position: Position): Document {
  if (doc.model.nodes[id]) return doc
  return {
    ...doc,
    model: { ...doc.model, nodes: { ...doc.model.nodes, [id]: { id, label: '', kind: null, value: null } } },
    layout: { ...doc.layout, [id]: position },
  }
}

export function setLabel(doc: Document, id: string, label: string): Document {
  return withNode(doc, id, (v) => (v.label === label ? v : { ...v, label }))
}

/** A kind's empty value. */
function emptyValue(kind: NodeKind): NodeValue {
  if (kind === 'number') return { kind, value: null }
  if (kind === 'toggle') return { kind, value: null }
  return { kind, value: '' }
}

/** Picks a new node's kind. Only once: a node's kind is fixed after that. */
export function chooseKind(doc: Document, id: string, kind: NodeKind): Document {
  return withNode(doc, id, (v) => (v.kind !== null ? v : { id: v.id, label: v.label, ...emptyValue(kind) }))
}

/**
 * Types a number into a number node, replacing its formula if it had one.
 * Notes on that formula's arrows are freed at `notePositions` (see keepEdgeNotes).
 */
export function setNumber(
  doc: Document,
  id: string,
  value: number | null,
  unit: NumberUnit | undefined,
  notePositions: Record<string, Position> = {},
): Document {
  const next = withNode(doc, id, (v) => {
    if (v.kind !== 'number' || (v.value === value && v.unit === unit && v.formula === undefined)) return v
    const next: Node = { id: v.id, label: v.label, kind: 'number', value }
    return unit ? { ...next, unit } : next
  })
  return keepEdgeNotes(doc, next, notePositions)
}

/**
 * Makes a number node calculated: `formula` is its text with node ids, e.g. "=[[revenue]] - [[costs]]".
 * Kept even if it has a mistake, but refused if it would close a loop (the canvas stays a DAG).
 * Notes on arrows the new formula no longer draws are kept (see keepEdgeNotes).
 */
export function setFormula(doc: Document, id: string, formula: string, notePositions: Record<string, Position> = {}): Document {
  if (formulaCreatesCycle(doc, id, formula)) return doc
  const next = withNode(doc, id, (v) =>
    v.kind !== 'number' || v.formula === formula ? v : { id: v.id, label: v.label, kind: 'number', value: null, formula },
  )
  return keepEdgeNotes(doc, next, notePositions)
}

export function setToggle(doc: Document, id: string, value: boolean | null): Document {
  return withNode(doc, id, (v) => (v.kind !== 'toggle' || v.value === value ? v : { ...v, value }))
}

export function setTextValue(doc: Document, id: string, value: string): Document {
  return withNode(doc, id, (v) => (v.kind !== 'text' || v.value === value ? v : { ...v, value }))
}

// ---------- edges ----------

/**
 * Whether a hand-drawn arrow from → to is allowed: both are nodes, no arrow (hand-drawn or from a
 * formula) already goes that way, and it doesn't close a loop (the canvas stays a DAG).
 */
export function canConnect(doc: Document, from: string, to: string): boolean {
  const { nodes } = doc.model
  if (!nodes[from] || !nodes[to] || createsCycle(doc, from, to)) return false
  return !modelEdges(doc).some((e) => e.from === from && e.to === to)
}

export function connect(doc: Document, id: string, from: string, to: string): Document {
  if (doc.model.edges[id] || !canConnect(doc, from, to)) return doc
  const edge: Edge = { id, from, to }
  return { ...doc, model: { ...doc.model, edges: { ...doc.model.edges, [id]: edge } } }
}

// ---------- notes ----------

/** A new note, open, numbered after the last one, optionally attached to something. */
export function addNote(
  doc: Document,
  id: string,
  position: Position,
  expandedPosition: Position,
  attachment: NoteAttachment = { kind: 'free' },
): Document {
  if (doc.notes[id]) return doc
  const number = Object.keys(doc.notes).length + 1
  const note: Note = { id, number, title: '', text: '', color: 'yellow', expanded: true, attachment, position, expandedPosition }
  return { ...doc, notes: { ...doc.notes, [id]: note } }
}

export function updateNote(doc: Document, id: string, patch: Partial<Pick<Note, 'title' | 'text' | 'color' | 'expanded'>>): Document {
  return withNote(doc, id, (n) => {
    const changed = (Object.keys(patch) as (keyof typeof patch)[]).some((k) => patch[k] !== n[k])
    return changed ? { ...n, ...patch } : n
  })
}

/**
 * Puts a note's minimized half where it was dropped: attached to a node corner or an edge,
 * or free at `position`. (`position` is kept either way, as its last free spot.)
 */
export function attachNote(doc: Document, id: string, attachment: NoteAttachment, position: Position): Document {
  return withNote(doc, id, (n) => {
    if (JSON.stringify(n.attachment) === JSON.stringify(attachment) && samePosition(n.position, position)) return n
    return { ...n, attachment, position }
  })
}

// ---------- text blocks ----------

export function addText(doc: Document, id: string, position: Position): Document {
  if (doc.texts[id]) return doc
  return { ...doc, texts: { ...doc.texts, [id]: { id, text: '', position } } }
}

export function setText(doc: Document, id: string, text: string): Document {
  const t = doc.texts[id]
  if (!t || t.text === text) return doc
  return { ...doc, texts: { ...doc.texts, [id]: { ...t, text } } }
}

// ---------- moving ----------

export type Move =
  | { kind: 'node'; id: string; position: Position }
  | { kind: 'text'; id: string; position: Position }
  | { kind: 'expandedNote'; id: string; position: Position }
  /** A minimized note dropped somewhere: where it now attaches is part of the move. */
  | { kind: 'note'; id: string; position: Position; attachment: NoteAttachment }

/** Applies several moves as one edit (e.g. everything in a multi-selection drag). */
export function moveItems(doc: Document, moves: Move[]): Document {
  let next = doc
  for (const m of moves) {
    if (m.kind === 'node' && next.model.nodes[m.id] && !samePosition(next.layout[m.id], m.position)) {
      next = { ...next, layout: { ...next.layout, [m.id]: m.position } }
    } else if (m.kind === 'text') {
      const t = next.texts[m.id]
      if (t && !samePosition(t.position, m.position)) next = { ...next, texts: { ...next.texts, [m.id]: { ...t, position: m.position } } }
    } else if (m.kind === 'expandedNote') {
      next = withNote(next, m.id, (n) => (samePosition(n.expandedPosition, m.position) ? n : { ...n, expandedPosition: m.position }))
    } else if (m.kind === 'note') {
      next = attachNote(next, m.id, m.attachment, m.position)
    }
  }
  return next
}

// ---------- deleting ----------

export type Deletion = { nodes?: string[]; edges?: string[]; notes?: string[]; texts?: string[] }

/**
 * Deletes nodes, edges, notes and text blocks together.
 * - A deleted node takes its edges with it.
 * - Notes attached to something deleted are kept, freed where they were on screen
 *   (`notePositions`, from the canvas; their last free spot if missing).
 * - Remaining notes are numbered 1, 2, 3… again.
 */
export function deleteItems(doc: Document, deletion: Deletion, notePositions: Record<string, Position> = {}): Document {
  const nodeIds = new Set((deletion.nodes ?? []).filter((id) => doc.model.nodes[id]))
  const edgeIds = new Set((deletion.edges ?? []).filter((id) => doc.model.edges[id]))
  for (const d of Object.values(doc.model.edges)) {
    if (nodeIds.has(d.from) || nodeIds.has(d.to)) edgeIds.add(d.id)
  }
  const noteIds = new Set((deletion.notes ?? []).filter((id) => doc.notes[id]))
  const textIds = new Set((deletion.texts ?? []).filter((id) => doc.texts[id]))
  if (!nodeIds.size && !edgeIds.size && !noteIds.size && !textIds.size) return doc

  const nodes = Object.fromEntries(Object.entries(doc.model.nodes).filter(([id]) => !nodeIds.has(id)))
  const layout = Object.fromEntries(Object.entries(doc.layout).filter(([id]) => !nodeIds.has(id)))
  const edges = Object.fromEntries(Object.entries(doc.model.edges).filter(([id]) => !edgeIds.has(id)))
  const texts = Object.fromEntries(Object.entries(doc.texts).filter(([id]) => !textIds.has(id)))

  // Arrows that go away: those deleted, and every arrow (formula ones too) to or from a deleted node.
  const goneEdges = new Set(edgeIds)
  for (const e of modelEdges(doc)) if (nodeIds.has(e.from) || nodeIds.has(e.to)) goneEdges.add(e.id)

  const notes: Record<string, Note> = {}
  for (const n of Object.values(doc.notes)) {
    if (noteIds.has(n.id)) continue
    const a = n.attachment
    const orphaned = (a.kind === 'node' && nodeIds.has(a.nodeId)) || (a.kind === 'edge' && goneEdges.has(a.edgeId))
    notes[n.id] = orphaned ? { ...n, attachment: { kind: 'free' }, position: notePositions[n.id] ?? n.position } : n
  }

  return { model: { nodes, edges }, layout, notes: renumberNotes(notes), texts }
}

/** Whether the canvas has nothing on it: no nodes, arrows, notes or text. */
export function isEmpty(doc: Document): boolean {
  return [doc.model.nodes, doc.model.edges, doc.notes, doc.texts].every((items) => Object.keys(items).length === 0)
}

/** Clears the canvas: every node, arrow, note and piece of text. An edit like any other, so it can be undone. */
export function clearAll(doc: Document): Document {
  return isEmpty(doc) ? doc : emptyDocument()
}
