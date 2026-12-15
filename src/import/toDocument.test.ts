/// <reference types="node" />
// Node's fs, to read the fixture: tests run in Node.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { computeValues } from '../core/engine'
import { formatCalculated, formatNumber } from '../core/numbers'
import { importXlsx, scaleFrom, workbookToDocument } from './toDocument'
import { ImportError, parseAddress, shiftReferences, type Cell } from './xlsx'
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

  it('uses the first projected year, not the actuals before it or the last one', () => {
    expect(summary.column).toBe('2026E')
    expect(summary.sheet).toBe('Operating Model')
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
      { name: 'Growth % (Orders)', reason: "it uses another year's value" },
      { name: 'Growth % (Average order value)', reason: "it uses another year's value" },
      { name: 'Growth % (Total revenue)', reason: "it uses another year's value" },
    ])
    expect(byName('Orders (millions)')).toMatchObject({ value: 371e6 })
  })

  it('renames repeated line items after the one above them', () => {
    expect(summary.renamed.map((r) => r.to)).toEqual(['Growth % (Orders)', 'Growth % (Average order value)', 'Growth % (Total revenue)'])
  })

  it('applies "$ in millions" except where a line item says its own unit; percentages are never scaled', () => {
    expect(shown('Total revenue')).toBe('$4.29B')
    expect(shown('Average order value ($)')).toBe('$113.95')
    // Typed-in values show exactly (an imported one is Excel's result); calculated ones are rounded.
    expect(shown('Orders (millions)')).toBe('371,000,000')
    expect(shown('Transaction take rate (% of GTV)')).toBe('7.17%')
    expect(shown('Operating margin %')).toBe('17.44%')
  })

  it('makes the title, subtitle and section headings text blocks', () => {
    expect(Object.values(doc.texts).map((t) => t.text)).toEqual([
      'Instacart Operating Model',
      '($ in millions, except per-order data)',
      'Revenue',
      'Costs',
    ])
    expect(summary.texts).toBe(4)
  })

  it('lays out results above what drives them', () => {
    const y = (name: string) => doc.layout[byName(name).id].y
    // The margin is a ratio of the result, so it sits beside it.
    expect(y('Operating margin %')).toBe(y('Operating profit (EBIT)'))
    expect(y('Total costs')).toBe(y('Total revenue'))
    expect(y('Operating profit (EBIT)')).toBeLessThan(y('Total revenue'))
    expect(y('Total revenue')).toBeLessThan(y('Gross transaction value (GTV)'))
    expect(y('Gross transaction value (GTV)')).toBeLessThan(y('Orders (millions)'))
    expect(Object.keys(doc.layout).sort()).toEqual(Object.keys(doc.model.nodes).sort())
  })

  it('joins a growth row to the line it describes with a hand-drawn arrow, and places it under it', () => {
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
    // Revenue on the left, as in the sheet, and costs wholly to its right.
    expect(Math.max(...revenue)).toBeLessThan(Math.min(...costs))

    const heading = (text: string) => Object.values(doc.texts).find((t) => t.text === text)!.position
    expect(heading('Revenue').y).toBeLessThan(doc.layout['total-revenue'].y)
    expect(heading('Costs').y).toBeLessThan(doc.layout['total-costs'].y)
    // Operating profit combines both sections, so it's above both groups rather than inside Costs.
    expect(doc.layout['operating-profit-ebit'].y).toBeLessThan(heading('Costs').y)
  })
})

/** A workbook with one sheet, from its cells: "B2": 5, or "B2": { formula: 'B3+B4', value: 5 }. */
const workbook = (cells: Record<string, string | number | Cell>) => {
  const rows = new Map<number, Map<number, Cell>>()
  for (const [address, c] of Object.entries(cells)) {
    const { row, col } = parseAddress(address)!
    if (!rows.has(row)) rows.set(row, new Map())
    rows.get(row)!.set(col, typeof c === 'object' ? c : { value: c })
  }
  return { sheets: [{ name: 'Model', rows }] }
}

describe('which year is imported', () => {
  const columnFor = (...years: (string | number)[]) => {
    const cells: Record<string, string | number> = { A2: 'Revenue' }
    years.forEach((y, i) => {
      cells[`${'BCDE'[i]}1`] = y
      cells[`${'BCDE'[i]}2`] = 100 + i
    })
    const { summary, doc } = workbookToDocument(workbook(cells))
    return [summary.column, (doc.model.nodes.revenue as { value: number }).value]
  }

  it.each([
    [['2024A', '2025A', '2026E', '2027E'], ['2026E', 102]],
    [['FY25A', 'FY26F', 'FY27F'], ['FY26F', 101]],
    [['2027E', '2026E', '2025A'], ['2026E', 101]], // newest first
    [[2024, 2025, '2026E', '2027E'], ['2026E', 102]], // only the projections are marked
    [['2024A', '2025A'], ['2025A', 101]], // no projections: the latest year
    [[2024, 2025, 2026], ['2026', 102]], // nothing says which are projections: the latest year
  ])('%j → %j', (years, expected) => {
    expect(columnFor(...years)).toEqual(expected)
  })
})

describe('laying out other models', () => {
  // Revenue → gross profit → EBIT → net income, with the rates in a section of their own.
  const { doc } = workbookToDocument(
    workbook({
      B1: '2025A',
      C1: '2026E',
      A2: 'Assumptions',
      A3: 'COGS share',
      C3: 0.4,
      A4: 'Tax share',
      C4: 0.25,
      A5: 'Income statement',
      A6: 'Revenue',
      C6: 1000,
      A7: 'Cost of goods sold',
      C7: { formula: 'C6*C3', value: 400 },
      A8: 'Gross profit',
      C8: { formula: 'C6-C7', value: 600 },
      A9: 'Gross margin %',
      C9: { formula: 'C8/C6', value: 0.6, format: 'percent' },
      A10: 'Overheads',
      C10: 200,
      A11: 'EBIT',
      C11: { formula: 'C8-C10', value: 400 },
      A12: 'Tax',
      C12: { formula: 'C11*C4', value: 100 },
      A13: 'Net income',
      C13: { formula: 'C11-C12', value: 300 },
      A14: 'Employees',
      C14: 50,
    }),
  )
  const at = (id: string) => doc.layout[id]

  it('puts the final result at the top and each step down a row', () => {
    const steps = ['net-income', 'ebit', 'gross-profit', 'revenue']
    expect(steps.map((id) => at(id).y)).toEqual([0, 150, 300, 450])
    expect(at('gross-margin').y).toBe(at('gross-profit').y)
    expect(at('cogs-share').y).toBeGreaterThan(at('cost-of-goods-sold').y)
  })

  it('puts line items connected to nothing under the tree', () => {
    const others = Object.keys(doc.layout).filter((id) => id !== 'employees')
    expect(at('employees').y).toBeGreaterThan(Math.max(...others.map((id) => at(id).y)))
  })
})

describe('nodes never overlap', () => {
  it('in the Instacart model', () => {
    const { doc } = instacart()
    const placed = Object.entries(doc.layout).map(([id, p]) => ({ ...p, width: Math.max(160, doc.model.nodes[id].label.length * 7 + 28) }))
    for (const a of placed) {
      for (const b of placed) {
        if (a !== b && a.y === b.y && a.x <= b.x) expect(a.x + a.width).toBeLessThan(b.x)
      }
    }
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
