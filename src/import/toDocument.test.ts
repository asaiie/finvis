/// <reference types="node" />
// Node's fs, to read the fixture: tests run in Node.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { computeValues } from '../core/engine'
import { formatCalculated, formatNumber } from '../core/numbers'
import { importXlsx, scaleFrom } from './toDocument'
import { ImportError, shiftReferences } from './xlsx'
import { parseXml } from './xml'

const instacart = () => importXlsx(readFileSync(new URL('./fixtures/instacart.xlsx', import.meta.url)))

describe('importing the Instacart operating model', () => {
  const { doc, summary } = instacart()
  const byName = (name: string) => Object.values(doc.model.nodes).find((n) => n.label === name)!
  const shown = (name: string) => {
    const n = byName(name)
    const r = computeValues(doc)[n.id]
    if (r) return r.ok ? formatCalculated(r.value, r.unit) : 'error'
    return n.kind === 'number' && n.value !== null ? formatNumber(n.value, n.unit) : ''
  }

  it('uses the latest year', () => {
    expect(summary.column).toBe('2031E')
    expect(summary.sheet).toBe('Projections')
  })

  it("carries over every same-year formula, and calculates what Excel did", () => {
    expect(summary.formulas).toBe(11)
    expect(summary.differs).toEqual([])
    expect(byName('Gross transaction value (GTV)')).toMatchObject({ formula: '=[[orders-millions]]*[[average-order-value]]' })
    expect(byName('Total costs')).toMatchObject({
      formula: '=SUM([[cost-of-revenue]], [[operating-expenses]], [[stock-based-compensation]], [[depreciation-amortization]])',
    })
    expect(byName('Operating profit (EBIT)')).toMatchObject({ formula: '=[[total-revenue]]-[[total-costs]]' })
  })

  it('imports formulas that use the year before as their value, and says so', () => {
    expect(summary.notCarriedOver).toEqual([
      { name: 'Orders (millions)', reason: "it uses another year's value" },
      { name: 'Average order value ($)', reason: "it uses another year's value" },
      { name: 'Growth % (Total revenue)', reason: "it uses another year's value" },
    ])
    expect(byName('Orders (millions)')).toMatchObject({ value: 520130066.354640 })
  })

  it('renames repeated line items after the one above them', () => {
    expect(summary.renamed.map((r) => r.to)).toEqual(['Growth % (Orders)', 'Growth % (Average order value)', 'Growth % (Total revenue)'])
  })

  it('applies "$ in millions" except where a line item says its own unit; percentages are never scaled', () => {
    expect(shown('Total revenue')).toBe('$6.73B')
    expect(shown('Average order value ($)')).toBe('$121.55')
    // Typed-in values show exactly (an imported one is Excel's result); calculated ones are rounded.
    expect(shown('Orders (millions)')).toBe('520,130,066.35464')
    expect(shown('Transaction take rate (% of GTV)')).toBe('7.2%')
    expect(shown('Operating margin %')).toBe('25.45%')
  })

  it('makes the title, subtitle, section headings and footnote text blocks', () => {
    expect(Object.values(doc.texts).map((t) => t.text)).toEqual([
      'Instacart Operating Model',
      '($ in millions, except per-order data)',
      'Revenue',
      'Costs',
      'Blue = input; black = formula. 2026E base year calibrated to Morgan Stanley estimates (10/29/26).',
    ])
    expect(summary.texts).toBe(5)
  })

  it('lays out results above what drives them', () => {
    const y = (name: string) => doc.layout[byName(name).id].y
    expect(y('Operating margin %')).toBeLessThan(y('Operating profit (EBIT)'))
    expect(y('Operating profit (EBIT)')).toBeLessThan(y('Total revenue'))
    expect(y('Total revenue')).toBeLessThan(y('Gross transaction value (GTV)'))
    expect(y('Gross transaction value (GTV)')).toBeLessThan(y('Orders (millions)'))
    expect(Object.keys(doc.layout).sort()).toEqual(Object.keys(doc.model.nodes).sort())
  })

  it('joins a growth row to the line it describes with a hand-drawn arrow, and places it beside it', () => {
    expect(Object.values(doc.model.edges).map((e) => `${e.from} → ${e.to}`)).toEqual([
      'growth-orders → orders-millions',
      'growth-average-order-value → average-order-value',
      'growth-total-revenue → total-revenue',
    ])
    const orders = doc.layout['orders-millions']
    const growth = doc.layout['growth-orders']
    expect(growth.y).toBeGreaterThan(orders.y)
    expect(Math.abs(growth.x - orders.x)).toBeLessThan(250)
  })

  it('keeps each section together under its heading, with results that combine them outside both', () => {
    const xs = (ids: string[]) => ids.map((id) => doc.layout[id].x)
    const revenue = xs(['orders-millions', 'gross-transaction-value-gtv', 'transaction-revenue', 'total-revenue'])
    const costs = xs(['cost-of-revenue', 'operating-expenses', 'stock-based-compensation', 'total-costs'])
    // The two groups don't interleave.
    expect(Math.max(...revenue) < Math.min(...costs) || Math.max(...costs) < Math.min(...revenue)).toBe(true)

    const heading = (text: string) => Object.values(doc.texts).find((t) => t.text === text)!.position
    expect(heading('Revenue').y).toBeLessThan(doc.layout['total-revenue'].y)
    expect(heading('Costs').y).toBeLessThan(doc.layout['total-costs'].y)
    // Operating profit combines both sections, so it's above both groups rather than inside Costs.
    expect(doc.layout['operating-profit-ebit'].y).toBeLessThan(heading('Costs').y)
  })
})

describe('refusing files it cannot use', () => {
  it("isn't a workbook", () => {
    expect(() => importXlsx(new TextEncoder().encode('name,value\nRevenue,5'))).toThrow(ImportError)
  })
})

describe('shared formulas', () => {
  it('move relative references and keep fixed ones', () => {
    expect(shiftReferences('B7*(1+C8)', 0, 1)).toBe('C7*(1+D8)')
    expect(shiftReferences('SUM(B26:B29)', 0, 2)).toBe('SUM(D26:D29)')
    expect(shiftReferences('$B$7*B8+$C9', 1, 1)).toBe('$B$7*C9+$C10')
    expect(shiftReferences('LOG10(B2)&"B2"', 0, 1)).toBe('LOG10(C2)&"B2"')
  })
})

describe('units from a title', () => {
  it.each([
    ['($ in millions, except per-order data)', { dollar: true, factor: 1e6 }],
    ['$000s', { dollar: true, factor: 1e3 }],
    ['In USD billions', { dollar: true, factor: 1e9 }],
    ['Orders (millions)', { dollar: false, factor: 1e6 }],
    ['FY2000 plan', undefined],
    ['Instacart Operating Model', undefined],
  ])('%s', (title, scale) => {
    expect(scaleFrom(title)).toEqual(scale)
  })
})

describe('xml', () => {
  it('reads elements, attributes, entities and prefixes', () => {
    const root = parseXml('<?xml version="1.0"?><x:a k="1 &amp; 2"><b>A &lt; B</b><c/></x:a>')
    expect(root).toMatchObject({ name: 'a', attrs: { k: '1 & 2' }, children: [{ name: 'b', text: 'A < B' }, { name: 'c' }] })
  })
})
