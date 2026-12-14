import { useState, type ReactNode, type RefObject } from 'react'
import { useReactFlow } from '@xyflow/react'
import { addItem, dragType, type ItemKind } from './addItem'

function NodeIcon() {
  return (
    <svg aria-hidden="true" width="24" height="16" viewBox="0 0 24 16">
      <rect x="1" y="1" width="22" height="14" rx="4" fill="#fff" stroke="#111" strokeWidth="1.25" />
      <line x1="5" y1="6" x2="12" y2="6" stroke="#111" strokeWidth="1.25" strokeLinecap="round" />
      <line x1="5" y1="10.5" x2="16" y2="10.5" stroke="#111" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  )
}

function NoteIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
      {/* Same as a minimized note: a yellow circle */}
      <circle cx="9" cy="9" r="8" fill="#fff3b0" stroke="#111" strokeWidth="1.25" />
    </svg>
  )
}

function TextIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
      <path d="M3.5 15 L9 3 L14.5 15 M5.6 10.5 H12.4" fill="none" stroke="#111" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function NewIcon() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
      <path d="M4 1.5 H11 L14.5 5 V16.5 H4 Z M11 1.5 V5 H14.5 M9.25 8 V14 M6.25 11 H12.25" fill="none" stroke="#111" strokeWidth="1.25" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

function ChevronIcon({ pointing }: { pointing: 'left' | 'right' }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
      <path
        d={pointing === 'left' ? 'M8.5 3 L4.5 7 L8.5 11' : 'M5.5 3 L9.5 7 L5.5 11'}
        fill="none"
        stroke="#111"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const ITEMS: { kind: ItemKind; label: string; icon: ReactNode }[] = [
  { kind: 'node', label: 'Node', icon: <NodeIcon /> },
  { kind: 'note', label: 'Note', icon: <NoteIcon /> },
  { kind: 'text', label: 'Text', icon: <TextIcon /> },
]

/**
 * Left sidebar: "New / Import" opens the start screen; click an item to add it in the middle of the view,
 * or drag it onto the canvas. Collapses to icons.
 */
export function Sidebar({ canvasRef, onNew }: { canvasRef: RefObject<HTMLDivElement | null>; onNew: () => void }) {
  const [collapsed, setCollapsed] = useState(false)
  const { screenToFlowPosition } = useReactFlow()

  const addInMiddle = (kind: ItemKind) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    addItem(kind, screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }), 'clicked')
  }

  return (
    <aside className={`sidebar${collapsed ? ' is-collapsed' : ''}`}>
      <div className="sidebar__header">
        <span className="sidebar__title">FINVIS</span>
        <button
          type="button"
          className="sidebar__toggle"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setCollapsed((c) => !c)}
        >
          <ChevronIcon pointing={collapsed ? 'right' : 'left'} />
        </button>
      </div>

      <button type="button" className="sidebar__item sidebar__item--new" title={collapsed ? 'New or import' : undefined} aria-label="New canvas or import" onClick={onNew}>
        <span className="sidebar__icon">
          <NewIcon />
        </span>
        <span className="sidebar__label">New / Import</span>
      </button>
      <div className="sidebar__divider" />

      {ITEMS.map((item) => (
        <button
          key={item.kind}
          type="button"
          className="sidebar__item"
          draggable
          aria-label={`Add ${item.label.toLowerCase()}`}
          title={collapsed ? item.label : undefined}
          onClick={() => addInMiddle(item.kind)}
          onDragStart={(e) => {
            e.dataTransfer.setData(dragType(item.kind), item.kind)
            e.dataTransfer.effectAllowed = 'copy'
          }}
        >
          <span className="sidebar__icon">{item.icon}</span>
          <span className="sidebar__label">{item.label}</span>
        </button>
      ))}

    </aside>
  )
}
