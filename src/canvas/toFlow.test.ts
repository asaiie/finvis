import { describe, expect, it } from 'vitest'
import { sampleDocument } from '../core/sample'
import { connect } from '../core/actions'
import { dottedEdgeId, expandedNoteId, isExpandedNoteId, noteIdOfExpanded, toFlowEdges, toFlowNodes, type UiState } from './toFlow'

function ui(overrides: Partial<UiState> = {}): UiState {
  return { sizes: {}, dragPositions: {}, selectedNodes: new Set(), selectedEdges: new Set(), flashIds: new Set(), ...overrides }
}

describe('toFlowNodes', () => {
  it('draws each node, and both halves of each note', () => {
    const nodes = toFlowNodes(sampleDocument(), ui())
    expect(nodes.map((n) => `${n.type}:${n.id}`)).toEqual([
      'model:profit',
      'model:revenue',
      'model:costs',
      'expandedNote:note-1-expanded',
      'minimizedNote:note-1',
      'expandedNote:note-2-expanded',
      'minimizedNote:note-2',
    ])
  })

  it("passes the document's own objects as node data", () => {
    const doc = sampleDocument()
    const nodes = toFlowNodes(doc, ui())
    expect(nodes.find((n) => n.id === 'revenue')!.data).toBe(doc.model.nodes.revenue)
    expect(nodes.find((n) => n.id === 'note-1-expanded')!.data).toBe(doc.notes['note-1'])
  })

  it("hides a collapsed note's expanded half", () => {
    const nodes = toFlowNodes(sampleDocument(), ui())
    expect(nodes.find((n) => n.id === 'note-1-expanded')!.hidden).toBe(true) // collapsed
    expect(nodes.find((n) => n.id === 'note-2-expanded')!.hidden).toBe(false) // open
  })

  it('puts an attached note on its corner, following its node while dragged', () => {
    const doc = sampleDocument() // note 1 is on Revenue's top-left corner
    const sizes = { revenue: { width: 160, height: 62 } }
    const still = toFlowNodes(doc, ui({ sizes })).find((n) => n.id === 'note-1')!
    expect(still.position).toEqual({ x: -130 - 12, y: 140 - 12 })

    const dragged = toFlowNodes(doc, ui({ sizes, dragPositions: { revenue: { x: 0, y: 0 } } }))
    expect(dragged.find((n) => n.id === 'revenue')!.position).toEqual({ x: 0, y: 0 })
    expect(dragged.find((n) => n.id === 'note-1')!.position).toEqual({ x: -12, y: -12 })
  })

  it('applies measured sizes, selection and highlight classes', () => {
    const nodes = toFlowNodes(
      sampleDocument(),
      ui({ sizes: { profit: { width: 160, height: 62 } }, selectedNodes: new Set(['profit']), attachTargetId: 'costs', flashIds: new Set(['costs']) }),
    )
    const profit = nodes.find((n) => n.id === 'profit')!
    expect(profit).toMatchObject({ selected: true, measured: { width: 160, height: 62 } })
    expect(nodes.find((n) => n.id === 'costs')!.className).toBe('is-attach-target is-flashing')
    expect(nodes.find((n) => n.id === 'revenue')!.selected).toBe(false)
  })
})

describe('toFlowEdges', () => {
  it("draws the formula's arrows (not deletable), hand-drawn ones (deletable), and a dotted line for each note", () => {
    const doc = connect(sampleDocument(), 'by-hand', 'revenue', 'costs')
    const edges = toFlowEdges(doc, ui({ selectedEdges: new Set(['formula:costs->profit']) }))
    expect(edges.map((e) => `${e.type}:${e.source}->${e.target}:${e.deletable}`)).toEqual([
      'formula:revenue->profit:false',
      'formula:costs->profit:false',
      'informational:revenue->costs:true',
      'dotted:note-1->note-1-expanded:false',
      'dotted:note-2->note-2-expanded:false',
    ])
    expect(edges.find((e) => e.id === 'formula:costs->profit')!.selected).toBe(true)
    expect(edges.find((e) => e.id === dottedEdgeId('note-1'))).toMatchObject({ selectable: false, deletable: false })
  })
})

describe('canvas ids', () => {
  it('round-trips expanded-note ids', () => {
    expect(expandedNoteId('note-7')).toBe('note-7-expanded')
    expect(isExpandedNoteId('note-7-expanded')).toBe(true)
    expect(isExpandedNoteId('note-7')).toBe(false)
    expect(noteIdOfExpanded('note-7-expanded')).toBe('note-7')
  })
})
