/**
 * An operating model in a spreadsheet → a finvis document.
 *
 * The sheet is read as a table: line items down the side, years across the top. Each line item becomes a
 * number node with the latest year's value, and its Excel formula, when finvis can express it, becomes the
 * node's formula, so the arrows are the model's real structure. Titles, section headings and footnotes
 * become text blocks. Everything is laid out as a tree: results at the top, what drives them below.
 *
 * What can't be carried over is imported as a typed-in value (Excel's own result) and listed in the summary:
 * formulas that use another year, another sheet, or a function finvis doesn't have.
 */
import type { Document, Node, NumberUnit, Position } from '../core/document'
import { emptyDocument } from '../core/document'
import { computeValues } from '../core/engine'
import { formulaCreatesCycle, modelEdges } from '../core/graph'
import { parseFormula } from '../core/formula/parse'
import { formatCalculated, formatNumber } from '../core/numbers'
import dagre from '@dagrejs/dagre'
import { columnName, ImportError, parseAddress, readXlsx, type Cell, type Sheet, type Workbook } from './xlsx'

/** More line items than this and the canvas stops being readable: the import is refused. */
export const MAX_NODES = 50

export type ImportSummary = {
  sheet: string
  /** The column the values come from, as its header says ("2031E"), or its letter if it has none. */
  column: string
  formulas: number
  inputs: number
  /** Line items with nothing in that column. */
  empty: number
  texts: number
  /** Formulas imported as values instead, and why. */
  notCarriedOver: { name: string; reason: string }[]
  renamed: { from: string; to: string }[]
  /** Calculated here, but not to what Excel saved: worth a look. */
  differs: { name: string; here: string; excel: string }[]
  otherSheets: string[]
}

export type Imported = { doc: Document; summary: ImportSummary }

type Scale = { dollar: boolean; factor: number }

type Row = {
  row: number
  label: string
  name: string
  id: string
  cell: Cell | undefined
  unit: NumberUnit | undefined
  factor: number
}

// ---------- reading the table ----------

const text = (cell: Cell | undefined): string | undefined =>
  typeof cell?.value === 'string' && cell.value.trim() ? cell.value.trim().replace(/\s+/g, ' ') : undefined
const hasNumber = (cell: Cell | undefined) => typeof cell?.value === 'number' || cell?.formula !== undefined

/** A year heading: 2031, 2031E, FY2031, FY31A, '31… → its year, for finding the latest. */
function yearOf(cell: Cell | undefined): number | undefined {
  if (typeof cell?.value === 'number') return Number.isInteger(cell.value) && cell.value >= 1900 && cell.value <= 2200 ? cell.value : undefined
  const m = /^(?:FY|CY)?\s*'?(\d{4}|\d{2})\s*[AEFPB]?$/i.exec(text(cell) ?? '')
  if (!m) return undefined
  return m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1])
}

/** "$ in millions", "($mm)", "in $ thousands", "$000s"… → dollars, and what to multiply by. */
export function scaleFrom(s: string): Scale | undefined {
  const dollar = /\$|usd|dollar/i.test(s)
  let factor = 1
  if (/\bbillions?\b|\bbn\b|\$b\b/i.test(s)) factor = 1e9
  else if (/\bmillions?\b|\bmm\b|\bmn\b|\$m\b/i.test(s)) factor = 1e6
  else if (/\bthousands?\b|(?<!\d)\$?000s?\b|\$k\b/i.test(s)) factor = 1e3
  return dollar || factor !== 1 ? { dollar, factor } : undefined
}

/** A unit the line item states itself, in brackets: "Orders (millions)", "Average order value ($)". */
function ownScale(label: string): Scale | undefined {
  for (const [, inside] of label.matchAll(/\(([^)]*)\)/g)) {
    if (inside.includes('%')) continue // "(% of GTV)" describes a percentage, not a scale
    const s = scaleFrom(inside)
    if (s) return s
  }
  return undefined
}

function pickSheet(workbook: Workbook): Sheet {
  const numbers = (s: Sheet) => [...s.rows.values()].reduce((n, cells) => n + [...cells.values()].filter(hasNumber).length, 0)
  const sheet = workbook.sheets.find((s) => numbers(s) > 0)
  if (!sheet) throw new ImportError("This workbook has no numbers in it, so there's no model to import.")
  return sheet
}

// ---------- the import ----------

export function workbookToDocument(workbook: Workbook): Imported {
  const sheet = pickSheet(workbook)
  const rowNumbers = [...sheet.rows.keys()].sort((a, b) => a - b)
  const cell = (row: number, col: number) => sheet.rows.get(row)?.get(col)

  // Years across the top: the row with the most year headings (at least two).
  let header: { row: number; years: Map<number, number> } | undefined
  for (const r of rowNumbers) {
    const years = new Map<number, number>()
    for (const [col, c] of sheet.rows.get(r)!) {
      const y = yearOf(c)
      if (y !== undefined) years.set(col, y)
    }
    if (years.size >= 2 && years.size > (header?.years.size ?? 0)) header = { row: r, years }
  }

  // The value columns, and the one to use: the latest year (rightmost if two say the same year), else the rightmost with numbers.
  let valueCols: number[]
  let col: number
  if (header) {
    valueCols = [...header.years.keys()]
    const latest = Math.max(...header.years.values())
    col = Math.max(...valueCols.filter((c) => header!.years.get(c) === latest))
  } else {
    const withNumbers = new Set<number>()
    for (const r of rowNumbers) for (const [c, x] of sheet.rows.get(r)!) if (typeof x.value === 'number' || x.formula) withNumbers.add(c)
    valueCols = [...withNumbers]
    col = Math.max(...valueCols)
  }
  const firstValueCol = Math.min(...valueCols)

  // Line items down the side: a row's name is its first text left of the values (sub-items are often indented a column).
  const labelOf = (r: number): string | undefined => {
    for (let c = 1; c < firstValueCol; c++) {
      const t = text(cell(r, c))
      if (t) return t
    }
    return undefined
  }
  if (firstValueCol <= 1) throw new ImportError(`Couldn't find the line item names: they should be in a column to the left of the numbers (sheet "${sheet.name}").`)

  // Which rows are line items (a name and a number in some year), and which are just text.
  const itemRows = rowNumbers.filter((r) => r !== header?.row && labelOf(r) && valueCols.some((c) => hasNumber(cell(r, c))))
  if (!itemRows.length) throw new ImportError(`Couldn't find any line items: rows with a name and numbers beside it (sheet "${sheet.name}").`)
  if (itemRows.length > MAX_NODES) {
    throw new ImportError(`This sheet has ${itemRows.length} line items; the most finvis can show clearly is ${MAX_NODES}. Try a smaller model, or a sheet with only the part you want to explain.`)
  }
  const firstItem = itemRows[0]
  const textRows = rowNumbers.filter((r) => !itemRows.includes(r) && r !== header?.row && labelOf(r))

  // "$ in millions" in a title or subtitle above the table applies to line items that don't say their own unit.
  const titleScale = textRows
    .filter((r) => r < firstItem)
    .map((r) => scaleFrom(labelOf(r)!))
    .find((s) => s)

  // ---------- names and ids ----------

  const labels = new Map(itemRows.map((r) => [r, labelOf(r)!]))
  const count = new Map<string, number>()
  for (const l of labels.values()) count.set(l.toLowerCase(), (count.get(l.toLowerCase()) ?? 0) + 1)
  const renamed: ImportSummary['renamed'] = []
  const usedNames = new Set<string>()
  const usedIds = new Set<string>()
  const rows = new Map<number, Row>()
  for (const r of itemRows) {
    const label = labels.get(r)!
    let name = label
    if (count.get(label.toLowerCase())! > 1) {
      // A repeated name ("Growth %") takes the name of the line item it sits under ("Growth % (Orders)").
      const above = [...itemRows].reverse().find((a) => a < r && count.get(labels.get(a)!.toLowerCase()) === 1)
      const context = above ? labels.get(above)!.replace(/\s*\([^)]*\)/g, '').trim() : ''
      name = context ? `${label} (${context})` : `${label} (row ${r})`
    }
    for (let n = 2; usedNames.has(name.toLowerCase()); n++) name = `${name.replace(/ \d+$/, '')} ${n}`
    usedNames.add(name.toLowerCase())
    if (name !== label) renamed.push({ from: `${label} (row ${r})`, to: name })

    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || `row-${r}`
    for (let n = 2; usedIds.has(id); n++) id = `${id.replace(/-\d+$/, '')}-${n}`
    usedIds.add(id)

    const c = cell(r, col)
    const percent = c?.format === 'percent' || label.includes('%')
    const scale = percent ? undefined : (ownScale(label) ?? titleScale)
    const unit: NumberUnit | undefined = percent ? 'percent' : scale?.dollar || c?.format === 'dollar' ? 'dollar' : undefined
    rows.set(r, { row: r, label, name, id, cell: c, unit, factor: scale?.factor ?? 1 })
  }

  // ---------- nodes and formulas ----------

  let doc = emptyDocument()
  const nodes: Record<string, Node> = {}
  for (const row of rows.values()) {
    const v = row.cell?.value
    // 15 significant digits, as the engine keeps: scaling leaves floating-point error (520.13 × 1e6 = 520130066.3546401).
    const value = typeof v === 'number' ? Number((v * row.factor).toPrecision(15)) : null
    nodes[row.id] = row.unit ? { id: row.id, label: row.name, kind: 'number', value, unit: row.unit } : { id: row.id, label: row.name, kind: 'number', value }
  }
  doc = { ...doc, model: { nodes, edges: {} } }

  const notCarriedOver: ImportSummary['notCarriedOver'] = []
  let formulas = 0
  for (const row of rows.values()) {
    const excel = row.cell?.formula
    if (excel === undefined) continue
    const translated = translateFormula(excel, col, rows, valueCols)
    let reason = 'reason' in translated ? translated.reason : undefined
    if (!reason && 'formula' in translated) {
      if (!parseFormula(translated.formula).ok) reason = `finvis can't read =${excel}`
      else if (formulaCreatesCycle(doc, row.id, translated.formula)) reason = 'it goes round in a circle'
      else {
        const node = doc.model.nodes[row.id] as Extract<Node, { kind: 'number' }>
        doc = { ...doc, model: { ...doc.model, nodes: { ...doc.model.nodes, [row.id]: { id: node.id, label: node.label, kind: 'number', value: null, formula: translated.formula } } } }
        formulas++
      }
    }
    if (reason) notCarriedOver.push({ name: row.name, reason })
  }

  // ---------- check against Excel ----------

  const computed = computeValues(doc)
  const differs: ImportSummary['differs'] = []
  for (const row of rows.values()) {
    const n = doc.model.nodes[row.id]
    const excel = row.cell?.value
    if (n.kind !== 'number' || n.formula === undefined || typeof excel !== 'number') continue
    const here = computed[row.id]
    const expected = excel * row.factor
    const close = here?.ok && Math.abs(here.value - expected) <= 1e-6 * Math.max(1, Math.abs(expected))
    if (!close) {
      differs.push({
        name: row.name,
        here: here?.ok ? formatCalculated(here.value, here.unit) : "can't be calculated",
        excel: formatCalculated(expected, row.unit),
      })
    }
  }

  // ---------- rows that describe the line above ----------

  // A line item that neither feeds nor uses anything, but describes the one above it (its growth, margin, rate…),
  // gets a hand-drawn arrow to it: a relationship without a calculation. It's then placed beside it.
  const inFormulas = new Set(modelEdges(doc).flatMap((e) => [e.from, e.to]))
  const edges: Document['model']['edges'] = {}
  for (const r of itemRows) {
    const row = rows.get(r)!
    if (inFormulas.has(row.id) || !DESCRIBES_ABOVE.test(row.label)) continue
    const above = [...itemRows].reverse().find((a) => a < r && !DESCRIBES_ABOVE.test(rows.get(a)!.label))
    if (above === undefined) continue
    const id = `edge-row-${r}`
    edges[id] = { id, from: row.id, to: rows.get(above)!.id }
  }
  doc = { ...doc, model: { ...doc.model, edges } }

  // ---------- sections ----------

  // Text above the years is the title; text among the line items heads a section, which holds the items below it.
  const tableStart = header?.row ?? firstItem
  const lastItem = itemRows[itemRows.length - 1]
  const titleRows = textRows.filter((r) => r < tableStart)
  const headingRows = textRows.filter((r) => r > tableStart && r < lastItem)
  const footRows = textRows.filter((r) => r > lastItem)
  const sectionOf = new Map<string, number>()
  for (const r of itemRows) {
    const heading = [...headingRows].reverse().find((h) => h < r)
    if (heading !== undefined) sectionOf.set(rows.get(r)!.id, heading)
  }
  // A result that combines sections (Operating profit = Revenue − Costs) sits between them, not in either:
  // one that uses another section's line and that nothing in its own section uses.
  const allEdges = modelEdges(doc)
  for (let changed = true; changed; ) {
    changed = false
    for (const [id, section] of sectionOf) {
      const usesOther = allEdges.some((e) => e.to === id && sectionOf.get(e.from) !== section)
      const usedInSection = allEdges.some((e) => e.from === id && sectionOf.get(e.to) === section)
      if (usesOther && !usedInSection) {
        sectionOf.delete(id)
        changed = true
      }
    }
  }

  // ---------- layout ----------

  const { positions: layout, groups } = layOut(doc, itemRows.map((r) => rows.get(r)!.id), sectionOf)
  const bounds = boundsOf(layout)
  const texts: Document['texts'] = {}
  const addText = (r: number, position: Position) => {
    texts[`text-row-${r}`] = { id: `text-row-${r}`, text: labelOf(r)!, position }
  }
  titleRows.forEach((r, i) => addText(r, { x: bounds.left, y: bounds.top - 70 - (titleRows.length - 1 - i) * 36 }))
  let unplaced = 0
  for (const r of headingRows) {
    const group = groups.get(r)
    addText(r, group ? { x: group.x, y: group.y - 44 } : { x: bounds.left - 240, y: bounds.top + unplaced++ * 48 })
  }
  footRows.forEach((r, i) => addText(r, { x: bounds.left, y: bounds.bottom + 60 + i * 36 }))

  doc = { ...doc, layout, texts }

  const values = [...rows.values()].map((r) => doc.model.nodes[r.id]).filter((n) => n.kind === 'number' && n.formula === undefined)
  return {
    doc,
    summary: {
      sheet: sheet.name,
      column: header ? (text(cell(header.row, col)) ?? String(header.years.get(col))) : columnName(col),
      formulas,
      inputs: values.length,
      empty: values.filter((n) => n.value === null).length,
      texts: Object.keys(texts).length,
      notCarriedOver,
      renamed,
      differs,
      otherSheets: workbook.sheets.filter((s) => s !== sheet).map((s) => s.name),
    },
  }
}

// ---------- formulas ----------

const SUPPORTED_FUNCTIONS = new Set(['SUM', 'MIN', 'MAX', 'IF'])

/**
 * An Excel formula (without "=") in column `col` → a finvis formula, e.g. "G7*(1+G8)" → "=[[orders]]*(1+[[growth]])".
 * References must be to line items in the same column; ranges (G26:G29) only inside SUM, MIN or MAX.
 */
export function translateFormula(excel: string, col: number, rows: Map<number, Row>, valueCols: number[]): { formula: string } | { reason: string } {
  const TOKEN =
    /\s+|"(?:[^"]|"")*"|(?:'(?:[^']|'')+'|[A-Za-z0-9_.]+)!|\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?(?![A-Za-z0-9_(])|[A-Za-z_][A-Za-z0-9_.]*(?=\s*\()|TRUE|FALSE|\d+\.?\d*(?:E[+-]?\d+)?%?|\.\d+(?:E[+-]?\d+)?%?|<=|>=|<>|[-+*/^(),<>=&%:]|[A-Za-z_][A-Za-z0-9_.]*|./giy
  let out = '='
  let previous = '' // the last token that wasn't space, to tell a sign from an operator
  const fnStack: string[] = []
  const lineItem = (address: string): Row | { reason: string } => {
    const at = parseAddress(address.replace(/\$/g, '').toUpperCase())!
    if (at.col !== col) {
      return { reason: valueCols.includes(at.col) ? "it uses another year's value" : `it uses cell ${address.replace(/\$/g, '')}, outside the table` }
    }
    const row = rows.get(at.row)
    return row ?? { reason: `it uses row ${at.row}, which isn't a line item` }
  }

  for (const m of excel.matchAll(TOKEN)) {
    const t = m[0]
    if (/^\s+$/.test(t)) {
      out += ' '
      continue
    }
    if (t.startsWith('"')) return { reason: 'it uses text' }
    if (t.endsWith('!')) return { reason: 'it uses another sheet' }
    if (/^\$?[A-Z]{1,3}\$?\d+:/.test(t)) {
      if (!['SUM', 'MIN', 'MAX'].includes(fnStack[fnStack.length - 1] ?? '')) return { reason: `it uses the range ${t}` }
      const [a, b] = t.split(':').map((x) => parseAddress(x.replace(/\$/g, '').toUpperCase())!)
      if (a.col !== col || b.col !== col) return { reason: "it uses another year's values" }
      const items = [...rows.values()].filter((r) => r.row >= Math.min(a.row, b.row) && r.row <= Math.max(a.row, b.row))
      if (!items.length) return { reason: `the range ${t} has no line items` }
      out += items.map((r) => `[[${r.id}]]`).join(', ')
    } else if (/^\$?[A-Z]{1,3}\$?\d+$/.test(t)) {
      const item = lineItem(t)
      if ('reason' in item) return item
      out += `[[${item.id}]]`
    } else if (/^[A-Za-z_]/.test(t) && /^\s*\(/.test(excel.slice(m.index + t.length))) {
      const fn = t.toUpperCase().replace(/^_XLFN\./, '')
      if (!SUPPORTED_FUNCTIONS.has(fn)) return { reason: `it uses ${fn}, which finvis doesn't have` }
      out += fn
      fnStack.push(fn)
    } else if (/^(TRUE|FALSE)$/i.test(t)) {
      out += t.toUpperCase() === 'TRUE' ? '1' : '0'
    } else if (/^[\d.]/.test(t)) {
      const percent = t.endsWith('%')
      const n = Number(percent ? t.slice(0, -1) : t)
      out += n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) + (percent ? '%' : '')
    } else if (/^[A-Za-z_]/.test(t)) {
      return { reason: `it uses the name "${t}"` }
    } else if (t === '&') {
      return { reason: 'it joins text' }
    } else if (t === '(') {
      // An opening bracket that isn't a function call's keeps the stack in step with the closing ones.
      if (!/[A-Za-z_][A-Za-z0-9_.]*$/.test(previous)) fnStack.push('')
      out += t
    } else if (t === ')') {
      fnStack.pop()
      out += t
    } else if (t === '+' && (previous === '' || /^[-+*/^(,<>=]$|^<=$|^>=$|^<>$/.test(previous))) {
      // A leading + (=+A1) means nothing in Excel; finvis doesn't read it.
      continue
    } else if (/^[-*/^,<>=]$|^<=$|^>=$|^<>$|^\+$/.test(t)) {
      out += t
    } else {
      return { reason: `finvis can't read =${excel}` }
    }
    previous = t
  }
  return { formula: out }
}

// ---------- layout ----------

const NODE_HEIGHT = 62
const LOOSE_PER_ROW = 5

/** A line item that describes the one above it rather than being a line of its own: "Growth %", "Margin", "YoY change"… */
const DESCRIBES_ABOVE = /growth|%|\byoy\b|y\/y|change|margin|\brate\b/i

/** Roughly how wide a node is drawn: at least 160px, wider for a long name or value. */
function sizeOf(n: Node, shown: string): { width: number; height: number } {
  const label = Math.round(n.label.length * 6.6) + 30
  const value = Math.round(shown.length * 9.5) + 50 // and the "=" badge
  return { width: Math.max(160, label, value), height: NODE_HEIGHT }
}

/**
 * A layered tree (dagre), results at the top and what drives them below, placed to keep arrows short,
 * uncrossed and clear of other nodes. Each section's line items are kept together as a group (its top-left
 * corner is returned, for the heading). Line items connected to nothing go in rows under it.
 */
function layOut(
  doc: Document,
  ids: string[],
  sectionOf: Map<string, number>,
): { positions: Record<string, Position>; groups: Map<number, Position> } {
  const computed = computeValues(doc)
  const size = new Map(
    ids.map((id) => {
      const n = doc.model.nodes[id]
      const r = computed[id]
      const shown = r?.ok ? formatCalculated(r.value, r.unit) : n.kind === 'number' && n.value !== null ? formatNumber(n.value, n.unit) : ''
      return [id, sizeOf(n, shown)]
    }),
  )
  const edges = modelEdges(doc).filter((e) => size.has(e.from) && size.has(e.to))
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]))

  const g = new dagre.graphlib.Graph({ compound: true })
  g.setGraph({ rankdir: 'BT', nodesep: 40, ranksep: 90, edgesep: 20 })
  g.setDefaultEdgeLabel(() => ({}))
  for (const id of ids) {
    if (!linked.has(id)) continue
    g.setNode(id, { ...size.get(id)! })
    const section = sectionOf.get(id)
    if (section === undefined) continue
    if (!g.hasNode(`section-${section}`)) g.setNode(`section-${section}`, {})
    g.setParent(id, `section-${section}`)
  }
  for (const e of edges) g.setEdge(e.from, e.to)
  dagre.layout(g)

  const positions: Record<string, Position> = {}
  const groups = new Map<number, Position>()
  let bottom = 0
  let left = 0
  for (const key of g.nodes()) {
    const { x, y, width, height } = g.node(key)
    const topLeft = { x: Math.round(x - width / 2), y: Math.round(y - height / 2) }
    if (key.startsWith('section-')) {
      groups.set(Number(key.slice('section-'.length)), topLeft)
      continue
    }
    positions[key] = topLeft
    bottom = Math.max(bottom, y + height / 2)
    left = Math.min(left, x - width / 2)
  }

  // The loose ones, in sheet order, in rows under the tree.
  const loose = ids.filter((id) => !linked.has(id))
  for (let i = 0; i < loose.length; i += LOOSE_PER_ROW) {
    let x = left
    const y = Math.round(bottom + 90 + (i / LOOSE_PER_ROW) * (NODE_HEIGHT + 30))
    for (const id of loose.slice(i, i + LOOSE_PER_ROW)) {
      positions[id] = { x: Math.round(x), y }
      x += size.get(id)!.width + 40
    }
  }
  return { positions, groups }
}

function boundsOf(layout: Record<string, Position>) {
  const ids = Object.keys(layout)
  return {
    left: Math.min(...ids.map((id) => layout[id].x)),
    top: Math.min(...ids.map((id) => layout[id].y)),
    bottom: Math.max(...ids.map((id) => layout[id].y)) + NODE_HEIGHT,
  }
}

/** An .xlsx file's bytes → a document and a summary of what was carried over. Throws ImportError for files it can't use. */
export const importXlsx = (bytes: Uint8Array): Imported => workbookToDocument(readXlsx(bytes))
