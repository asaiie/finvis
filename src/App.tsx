import {
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  ControlButton,
  Panel,
  type Connection,
  type Edge as RFEdge,
  type IsValidConnection,
  type OnBeforeDelete,
  type OnEdgesChange,
  type OnNodeDrag,
  type OnNodesChange,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type RefObject } from 'react'
import { ModelNode } from './nodes/ModelNode'
import { MinimizedNoteNode } from './nodes/MinimizedNoteNode'
import { ExpandedNoteNode } from './nodes/ExpandedNoteNode'
import { TextNode } from './nodes/TextNode'
import { Edge } from './edges/Edge'
import { PreviewEdge } from './edges/PreviewEdge'
import type { Position } from './core/document'
import { canConnect, clearAll, connect, deleteItems, isEmpty, moveItems, updateNote, type Deletion, type Move } from './core/actions'
import { dispatch, dispatchUnrecorded, getDocument, redo, showStartScreen, undo, useDocument } from './core/store'
import { StartScreen } from './StartScreen'
import { ripple } from './core/ripple'
import { playRipple } from './canvas/rippleStore'
import { RippleChips } from './canvas/RippleChips'
import {
  expandedNoteId,
  isExpandedNoteId,
  noteIdOfExpanded,
  toFlowEdges,
  toFlowNodes,
  drawnNodeRect,
  type FlowNode,
  type UiState,
} from './canvas/toFlow'
import { attachmentTargetId, findAttachment, MINIMIZED_NOTE_SIZE } from './canvas/noteLayout'
import { Sidebar } from './Sidebar'
import { OutlinePanel } from './OutlinePanel'
import { addItem, draggedKind } from './addItem'
import { JumpContext } from './links/jump'
import { useNotesOnScreen } from './canvas/notesOnScreen'

const nodeTypes = { model: ModelNode, minimizedNote: MinimizedNoteNode, expandedNote: ExpandedNoteNode, text: TextNode }
const edgeTypes = { formula: Edge, informational: Edge, dotted: Edge }

const noteCentre = (topLeft: Position): Position => ({ x: topLeft.x + MINIMIZED_NOTE_SIZE / 2, y: topLeft.y + MINIMIZED_NOTE_SIZE / 2 })

/** A copy of `set` with `id` added or removed, or `set` itself if that changes nothing. */
function toggled(set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> {
  if (set.has(id) === on) return set
  const next = new Set(set)
  if (on) next.add(id)
  else next.delete(id)
  return next
}

export default function App() {
  const canvasRef = useRef<HTMLDivElement>(null)
  // The start screen: on a first visit (nothing saved yet, so a choice must be made), or from "New" (closable).
  const [start, setStart] = useState<'first' | 'new' | undefined>(showStartScreen ? 'first' : undefined)
  const closeStart = useCallback(() => setStart(undefined), [])
  return (
    <ReactFlowProvider>
      <div className="app">
        <Sidebar canvasRef={canvasRef} onNew={() => setStart('new')} />
        <Canvas canvasRef={canvasRef} />
      </div>
      {start && <StartScreen closable={start === 'new'} onClose={closeStart} />}
    </ReactFlowProvider>
  )
}

/**
 * The canvas, and the outline beside it (which shares its selection and links). It draws the document (from the store) and turns what the user does into actions.
 * It also keeps what the document doesn't: measured sizes, positions mid-drag, selection, highlights.
 */
function Canvas({ canvasRef }: { canvasRef: RefObject<HTMLDivElement | null> }) {
  const doc = useDocument((s) => s.doc)
  const { screenToFlowPosition, setCenter, getZoom, getInternalNode } = useReactFlow()
  const notesOnScreen = useNotesOnScreen()

  const [sizes, setSizes] = useState<UiState['sizes']>({})
  const [dragPositions, setDragPositions] = useState<UiState['dragPositions']>({})
  const [selectedNodes, setSelectedNodes] = useState<ReadonlySet<string>>(new Set())
  const [selectedEdges, setSelectedEdges] = useState<ReadonlySet<string>>(new Set())
  const [attachTargetId, setAttachTargetId] = useState<string | undefined>(undefined)
  const [flashIds, setFlashIds] = useState<ReadonlySet<string>>(new Set())
  const [outlineOpen, setOutlineOpen] = useState(false)
  const closeOutline = useCallback(() => setOutlineOpen(false), [])

  const ui: UiState = useMemo(
    () => ({ sizes, dragPositions, selectedNodes, selectedEdges, attachTargetId, flashIds }),
    [sizes, dragPositions, selectedNodes, selectedEdges, attachTargetId, flashIds],
  )
  const nodes = useMemo(() => toFlowNodes(doc, ui), [doc, ui])
  const edges = useMemo(() => toFlowEdges(doc, ui), [doc, ui])

  // Undo: ⌘Z / Ctrl+Z. Redo: ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y. Not while typing in a field, which keeps its own text undo.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      const key = e.key.toLowerCase()
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if ((key === 'z' && e.shiftKey) || (key === 'y' && !e.shiftKey)) {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
  const canUndo = useDocument((s) => s.past.length > 0)
  const canRedo = useDocument((s) => s.future.length > 0)
  const empty = useDocument((s) => isEmpty(s.doc))

  // After an edit that changes values, show the change spreading through the model.
  useEffect(
    () =>
      useDocument.subscribe((state, previous) => {
        const r = ripple(previous.doc, state.doc)
        if (r) playRipple(r)
      }),
    [],
  )

  // The latest document and UI state, for handlers that run outside rendering.
  const latest = useRef({ doc, ui })
  useEffect(() => {
    latest.current = { doc, ui }
  }, [doc, ui])

  /** What a minimized note with its top-left at `topLeft` would attach to if dropped now. */
  const attachmentAt = useCallback((topLeft: Position) => {
    const { doc, ui } = latest.current
    return findAttachment(noteCentre(topLeft), doc, (id) => drawnNodeRect(doc, ui, id))
  }, [])

  // Sizes, selection and drags come in as React Flow changes. Mid-drag positions are kept here;
  // when a drag ends, the moves go to the document as one edit (a dropped note attaches to what it's on).
  const onNodesChange: OnNodesChange<FlowNode> = useCallback(
    (changes) => {
      const measured: UiState['sizes'] = {}
      const dragging: Record<string, Position> = {}
      const dropped: Record<string, Position> = {}
      const selection: [string, boolean][] = []

      for (const c of changes) {
        if (c.type === 'dimensions' && c.dimensions) measured[c.id] = c.dimensions
        else if (c.type === 'select') selection.push([c.id, c.selected])
        else if (c.type === 'position') {
          const position = c.position ?? latest.current.ui.dragPositions[c.id]
          if (!position) continue
          if (c.dragging) dragging[c.id] = position
          else dropped[c.id] = position
        }
      }

      if (Object.keys(dropped).length) {
        const { doc } = latest.current
        const moves: Move[] = Object.entries(dropped).map(([id, position]): Move => {
          if (isExpandedNoteId(id)) return { kind: 'expandedNote', id: noteIdOfExpanded(id), position }
          if (doc.notes[id]) return { kind: 'note', id, position, attachment: attachmentAt(position) }
          if (doc.texts[id]) return { kind: 'text', id, position }
          return { kind: 'node', id, position }
        })
        dispatch(moveItems, moves)
      }

      if (Object.keys(dragging).length || Object.keys(dropped).length) {
        setDragPositions((prev) => {
          const next = { ...prev, ...dragging }
          for (const id of Object.keys(dropped)) delete next[id]
          return next
        })
      }
      if (Object.keys(measured).length) {
        setSizes((prev) => {
          const changed = Object.entries(measured).filter(([id, s]) => prev[id]?.width !== s.width || prev[id]?.height !== s.height)
          return changed.length ? { ...prev, ...Object.fromEntries(changed) } : prev
        })
      }
      if (selection.length) setSelectedNodes((prev) => selection.reduce((set, [id, on]) => toggled(set, id, on), prev))
    },
    [attachmentAt],
  )

  const onEdgesChange: OnEdgesChange = useCallback((changes) => {
    for (const c of changes) {
      if (c.type === 'select') setSelectedEdges((prev) => toggled(prev, c.id, c.selected))
    }
  }, [])

  // While a minimized note is dragged, highlight the node or arrow it would attach to.
  const onNodeDrag: OnNodeDrag<FlowNode> = useCallback(
    (_, node) => {
      if (node.type === 'minimizedNote') setAttachTargetId(attachmentTargetId(attachmentAt(node.position)))
    },
    [attachmentAt],
  )
  const onNodeDragStop = useCallback(() => setAttachTargetId(undefined), [])

  // Deleting goes through the document, not React Flow: work out what's being deleted, apply it as one
  // edit, and tell React Flow not to remove anything itself.
  // - Either half of a note deletes the whole note.
  // - Notes attached to something deleted stay where they are on screen.
  const onBeforeDelete: OnBeforeDelete<FlowNode, RFEdge> = useCallback(
    async ({ nodes: toDelete, edges: edgesToDelete }) => {
      const deletion: Required<Deletion> = { nodes: [], edges: [], notes: [], texts: [] }
      for (const n of toDelete) {
        if (n.type === 'model') deletion.nodes.push(n.id)
        else if (n.type === 'text') deletion.texts.push(n.id)
        else if (n.type === 'minimizedNote') deletion.notes.push(n.id)
        else if (n.type === 'expandedNote') deletion.notes.push(noteIdOfExpanded(n.id))
      }
      for (const e of edgesToDelete) if (e.type === 'informational') deletion.edges.push(e.id)

      dispatch(deleteItems, deletion, notesOnScreen())
      setSelectedNodes(new Set())
      setSelectedEdges(new Set())
      return false
    },
    [notesOnScreen],
  )

  const onConnect = useCallback((c: Connection) => dispatch(connect, `edge-${crypto.randomUUID()}`, c.source, c.target), [])

  // No loops (the canvas stays a DAG), and at most one arrow between the same two nodes in the same direction.
  const isValidConnection: IsValidConnection = useCallback((c) => canConnect(getDocument(), c.source, c.target), [])

  // Clicking a link: pan to its target, select it and flash it. A collapsed note opens, and the view
  // centres on its expanded note (where its text is).
  const flashTimer = useRef<number | undefined>(undefined)
  const jumpTo = useCallback(
    (id: string) => {
      const doc = getDocument()
      const note = doc.notes[id]
      if (!note && !doc.model.nodes[id]) return
      if (note && !note.expanded) dispatchUnrecorded(updateNote, id, { expanded: true })
      const focusId = note ? expandedNoteId(id) : id

      setSelectedNodes(new Set([id]))
      setSelectedEdges(new Set())

      const focus = getInternalNode(focusId) ?? getInternalNode(id)
      if (focus) {
        const { x, y } = focus.internals.positionAbsolute
        const width = focus.measured.width ?? 0
        const height = focus.measured.height ?? 0
        const zoom = getZoom()
        setCenter(x + width / 2, y + height / 2, { zoom: zoom < 0.75 ? 1 : zoom, duration: 450 })
      }

      setFlashIds(new Set(note ? [id, focusId] : [id]))
      window.clearTimeout(flashTimer.current)
      flashTimer.current = window.setTimeout(() => setFlashIds(new Set()), 1400)
    },
    [getInternalNode, getZoom, setCenter],
  )
  useEffect(() => () => window.clearTimeout(flashTimer.current), [])

  // Dragging an item from the sidebar onto the canvas. While a note is dragged over a node or arrow, that is highlighted.
  const onDragOver = useCallback(
    (e: DragEvent) => {
      const kind = draggedKind(e.dataTransfer.types)
      if (!kind) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      if (kind !== 'note') return
      const centre = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      const topLeft = { x: centre.x - MINIMIZED_NOTE_SIZE / 2, y: centre.y - MINIMIZED_NOTE_SIZE / 2 }
      setAttachTargetId(attachmentTargetId(attachmentAt(topLeft)))
    },
    [screenToFlowPosition, attachmentAt],
  )

  const onDrop = useCallback(
    (e: DragEvent) => {
      const kind = draggedKind(e.dataTransfer.types)
      if (!kind) return
      e.preventDefault()
      setAttachTargetId(undefined)
      const centre = screenToFlowPosition({ x: e.clientX, y: e.clientY })
      const topLeft = { x: centre.x - MINIMIZED_NOTE_SIZE / 2, y: centre.y - MINIMIZED_NOTE_SIZE / 2 }
      addItem(kind, centre, 'dropped', kind === 'note' ? attachmentAt(topLeft) : undefined)
    },
    [screenToFlowPosition, attachmentAt],
  )

  const onDragLeave = useCallback(() => setAttachTargetId(undefined), [])

  return (
    <JumpContext.Provider value={jumpTo}>
      <div ref={canvasRef} className="canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onBeforeDelete={onBeforeDelete}
          onConnect={onConnect}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onDragLeave={onDragLeave}
          isValidConnection={isValidConnection}
          connectionLineComponent={PreviewEdge}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          fitViewOptions={{ maxZoom: 1 }}
          minZoom={0.1}
          maxZoom={4}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#d4d4d4" />
          <Controls position="bottom-right" showInteractive={false}>
            <ControlButton onClick={undo} disabled={!canUndo} title="Undo (⌘Z)" aria-label="Undo">
              <UndoIcon />
            </ControlButton>
            <ControlButton onClick={redo} disabled={!canRedo} title="Redo (⇧⌘Z)" aria-label="Redo">
              <UndoIcon flipped />
            </ControlButton>
            <ControlButton
              onClick={() => dispatch(clearAll)}
              disabled={empty}
              title="Clear the canvas (⌘Z brings it back)"
              aria-label="Clear the canvas"
            >
              <ClearIcon />
            </ControlButton>
          </Controls>
          <RippleChips />
          {!outlineOpen && (
            <Panel position="top-right">
              <button type="button" className="outline-open" onClick={() => setOutlineOpen(true)}>
                <OutlineIcon />
                Outline
              </button>
            </Panel>
          )}
        </ReactFlow>
      </div>
      {outlineOpen && <OutlinePanel selected={selectedNodes} onClose={closeOutline} />}
    </JumpContext.Provider>
  )
}

/** A curved arrow back (undo), or forward when flipped (redo). */
/** Lines stepping in, like the outline's nesting. */
function OutlineIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path d="M2 3.5h9M5 8h9M8 12.5h6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

/** A wastebasket. */
function ClearIcon() {
  return (
    <svg viewBox="0 0 16 16" style={{ fill: 'none' }} aria-hidden>
      <path d="M2.5 4.5h11M6.5 4.5V3h3v1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 4.5l.7 9h6.6l.7-9" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

function UndoIcon({ flipped = false }: { flipped?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" style={{ fill: 'none', transform: flipped ? 'scaleX(-1)' : undefined }} aria-hidden>
      <path d="M5.5 4 2.5 7l3 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M3 7h6.5a3.5 3.5 0 0 1 0 7H8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
