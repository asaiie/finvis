import { describe, expect, it } from 'vitest'
import { emptyDocument, type Document, type Node } from './document'
import { modelEdges } from './graph'
import { instacartDocument } from './instacartSample'
import { filterOutline, outlineOf, type OutlineItem } from './outline'

/** One line per row, indented; links end in ↗. */
const lines = (items: OutlineItem[], depth = 0): string[] =>
  items.flatMap((i) => [`${'  '.repeat(depth)}${i.id}${i.link ? ' ↗' : ''}`, ...lines(i.children, depth + 1)])
const all = (items: OutlineItem[]): OutlineItem[] => items.flatMap((i) => [i, ...all(i.children)])

/** Number nodes left to right in the order given: typed in, or with a formula. */
const model = (nodes: Record<string, string | null>): Document => ({
  ...emptyDocument(),
  model: {
    nodes: Object.fromEntries(
      Object.entries(nodes).map(([id, f]): [string, Node] => [id, { id, label: id, kind: 'number', value: null, ...(f ? { formula: f } : {}) }]),
    ),
    edges: {},
  },
  layout: Object.fromEntries(Object.keys(nodes).map((id, i) => [id, { x: i * 100, y: 0 }])),
})

describe('the outline', () => {
  it('nests what drives each node under it, in full once and as links elsewhere', () => {
    const doc = model({
      revenue: '=[[price]]*[[units]]',
      profit: '=[[revenue]]-[[costs]]',
      costs: '=[[units]]*[[unit-cost]]',
      price: null,
      units: null,
      'unit-cost': null,
      headcount: null,
    })
    const { items, loose, parents } = outlineOf(doc)
    expect(lines(items)).toEqual(['profit', '  revenue', '    price', '    units', '  costs', '    units ↗', '    unit-cost'])
    expect(loose).toEqual(['headcount'])
    expect(parents.get('units')).toBe('revenue')
    expect(parents.has('profit')).toBe(false)
  })

  it('puts a ratio after its result, not above it', () => {
    const doc = model({ margin: '=[[profit]]/[[sales]]', profit: '=[[sales]]-[[costs]]', sales: null, costs: null })
    expect(lines(outlineOf(doc).items)).toEqual(['profit', '  sales', '  costs', 'margin', '  profit ↗', '  sales ↗'])
  })

  it('includes hand-drawn arrows', () => {
    const doc = model({ growth: null, reason: null })
    doc.model.edges = { e: { id: 'e', from: 'reason', to: 'growth' } }
    expect(lines(outlineOf(doc).items)).toEqual(['growth', '  reason'])
  })

  it('is finite, and leaves nothing out, if a saved model has a loop', () => {
    const { items } = outlineOf(model({ a: '=[[b]]', b: '=[[a]]' }))
    expect(all(items).filter((i) => !i.link).map((i) => i.id).sort()).toEqual(['a', 'b'])
  })

  it('is empty for an empty canvas', () => {
    expect(outlineOf(emptyDocument())).toMatchObject({ items: [], loose: [] })
  })

  it('has every node of the sample in full once, and a row for every arrow', () => {
    const doc = instacartDocument()
    const { items, loose } = outlineOf(doc)
    const rows = all(items)
    expect([...rows.filter((r) => !r.link).map((r) => r.id), ...loose].sort()).toEqual(Object.keys(doc.model.nodes).sort())
    expect(rows.length - items.length).toBe(modelEdges(doc).length)
    expect(items.map((i) => i.id)).toEqual(['ebit', 'operating_margin'])
    expect(items[0].children.map((i) => i.id)).toEqual(['total_revenue', 'total_costs'])
  })
})

describe('searching the outline', () => {
  const doc = model({ revenue: '=[[price]]*[[units]]', profit: '=[[revenue]]-[[costs]]', costs: '=[[units]]*2', price: null, units: null, spare: null })
  const search = (...ids: string[]) => filterOutline(outlineOf(doc), (id) => ids.includes(id))

  it('keeps what is above a match, and shows a node that drives several things once', () => {
    const { items, matches } = search('units')
    expect(lines(items)).toEqual(['profit', '  revenue', '    units'])
    expect(matches).toEqual(['units'])
  })

  it('lists matches from the top down, unconnected ones last', () => {
    const { items, loose, matches } = search('spare', 'costs', 'revenue')
    expect(lines(items)).toEqual(['profit', '  revenue', '  costs'])
    expect(loose).toEqual(['spare'])
    expect(matches).toEqual(['revenue', 'costs', 'spare'])
  })

  it('is empty when nothing matches', () => {
    expect(search()).toEqual({ items: [], loose: [], matches: [] })
  })
})
