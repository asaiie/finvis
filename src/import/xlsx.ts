/**
 * Reads an .xlsx file (a zip of XML files) into plain cells: what each cell shows, its formula if it has one,
 * and whether its number format is a percentage or dollars. Nothing here knows about finvis documents.
 */
import { unzipSync, strFromU8 } from 'fflate'
import { child, childrenNamed, parseXml, type XmlElement } from './xml'

export type Cell = {
  /** The value Excel last calculated and saved (numbers, text, TRUE/FALSE); undefined if empty or an error. */
  value?: number | string | boolean
  /** The formula without its "=", e.g. "B7*B9". Shared formulas are expanded to this cell's own references. */
  formula?: string
  /** From the cell's number format. */
  format?: 'percent' | 'dollar'
}

export type Sheet = {
  name: string
  /** By row, then column, both counted from 1 (A = 1). */
  rows: Map<number, Map<number, Cell>>
}

export type Workbook = { sheets: Sheet[] }

/** Thrown with a message to show the person importing. */
export class ImportError extends Error {}

export function readXlsx(bytes: Uint8Array): Workbook {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes)
  } catch {
    throw new ImportError("This isn't an Excel workbook (.xlsx). If it's an older .xls file, save it as .xlsx first.")
  }
  const read = (path: string): XmlElement | undefined => {
    const f = files[path]
    if (!f) return undefined
    try {
      return parseXml(strFromU8(f))
    } catch {
      throw new ImportError(`Part of this workbook can't be read (${path}). It may be damaged.`)
    }
  }

  const workbook = read('xl/workbook.xml')
  if (!workbook) throw new ImportError("This isn't an Excel workbook (.xlsx): it has no workbook inside.")
  const rels = read('xl/_rels/workbook.xml.rels')
  const targets = new Map(childrenNamed(rels, 'Relationship').map((r) => [r.attrs.Id, r.attrs.Target]))

  const strings = childrenNamed(read('xl/sharedStrings.xml'), 'si').map(stringItem)
  const formats = cellFormats(read('xl/styles.xml'))

  const sheets: Sheet[] = []
  for (const s of childrenNamed(child(workbook, 'sheets'), 'sheet')) {
    if (s.attrs.state === 'hidden' || s.attrs.state === 'veryHidden') continue
    const target = targets.get(s.attrs.id)
    if (!target) continue
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`
    const xml = read(path)
    if (xml) sheets.push({ name: s.attrs.name ?? 'Sheet', rows: readCells(xml, strings, formats) })
  }
  if (!sheets.length) throw new ImportError('This workbook has no sheets to import.')
  return { sheets }
}

/** A shared string: plain (<t>) or rich text in runs (<r><t>); phonetic guides (<rPh>) left out. */
function stringItem(si: XmlElement): string {
  const t = child(si, 't')
  if (t) return t.text
  return childrenNamed(si, 'r')
    .map((r) => child(r, 't')?.text ?? '')
    .join('')
}

// Built-in number formats: 9 and 10 are percentages; 5–8 are currency in the workbook's locale.
const BUILT_IN_PERCENT = new Set([9, 10])
const BUILT_IN_CURRENCY = new Set([5, 6, 7, 8])

/** For each cell style (by index), whether its number format is a percentage or dollars. */
function cellFormats(styles: XmlElement | undefined): ('percent' | 'dollar' | undefined)[] {
  const codes = new Map(childrenNamed(child(styles, 'numFmts'), 'numFmt').map((f) => [Number(f.attrs.numFmtId), f.attrs.formatCode ?? '']))
  return childrenNamed(child(styles, 'cellXfs'), 'xf').map((xf) => {
    const id = Number(xf.attrs.numFmtId ?? 0)
    // Quoted text and colours aside, a % or a $ in the format code says what it shows.
    const code = (codes.get(id) ?? '').replace(/"[^"]*"/g, '').replace(/\[(?!\$)[^\]]*\]/g, '')
    if (BUILT_IN_PERCENT.has(id) || code.includes('%')) return 'percent'
    if (BUILT_IN_CURRENCY.has(id) || code.includes('$')) return 'dollar'
    return undefined
  })
}

/** "C11" → { row: 11, col: 3 }. */
export function parseAddress(address: string): { row: number; col: number } | undefined {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(address)
  if (!m) return undefined
  let col = 0
  for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64)
  return { row: Number(m[2]), col }
}

export function columnName(col: number): string {
  let name = ''
  for (let c = col; c > 0; c = Math.floor((c - 1) / 26)) name = String.fromCharCode(65 + ((c - 1) % 26)) + name
  return name
}

function readCells(sheet: XmlElement, strings: string[], formats: ('percent' | 'dollar' | undefined)[]): Map<number, Map<number, Cell>> {
  const rows = new Map<number, Map<number, Cell>>()
  // Shared formulas: written once on the first cell, the others say only which one they share (si).
  const shared = new Map<string, { formula: string; row: number; col: number }>()

  for (const row of childrenNamed(child(sheet, 'sheetData'), 'row')) {
    for (const c of childrenNamed(row, 'c')) {
      const at = parseAddress(c.attrs.r ?? '')
      if (!at) continue
      const cell: Cell = {}

      const raw = child(c, 'v')?.text
      const type = c.attrs.t ?? 'n'
      if (type === 's' && raw !== undefined) cell.value = strings[Number(raw)]
      else if (type === 'inlineStr') cell.value = stringItem(child(c, 'is') ?? { name: 'is', attrs: {}, children: [], text: '' })
      else if (type === 'str' && raw !== undefined) cell.value = raw
      else if (type === 'b' && raw !== undefined) cell.value = raw === '1'
      else if (type === 'n' && raw !== undefined && raw.trim() !== '' && Number.isFinite(Number(raw))) cell.value = Number(raw)

      const f = child(c, 'f')
      if (f) {
        const text = f.text.trim()
        if (f.attrs.t === 'shared' && f.attrs.si !== undefined) {
          if (text) shared.set(f.attrs.si, { formula: text, row: at.row, col: at.col })
          const master = shared.get(f.attrs.si)
          if (master) cell.formula = text || shiftReferences(master.formula, at.row - master.row, at.col - master.col)
        } else if (text) {
          cell.formula = text
        }
      }

      const format = formats[Number(c.attrs.s ?? 0)]
      if (format) cell.format = format

      if (cell.value === undefined && cell.formula === undefined && !cell.format) continue
      let cells = rows.get(at.row)
      if (!cells) rows.set(at.row, (cells = new Map()))
      cells.set(at.col, cell)
    }
  }
  return rows
}

/**
 * A formula copied `rows` down and `cols` across, as Excel does when it fills a shared formula:
 * relative references move, ones fixed with $ don't. Text in quotes is left alone.
 */
export function shiftReferences(formula: string, rows: number, cols: number): string {
  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/(?<![A-Za-z0-9_.])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])/g, (_, colFixed: string, col: string, rowFixed: string, row: string) => {
            const c = colFixed ? col : columnName(parseAddress(`${col}1`)!.col + cols)
            const r = rowFixed ? row : String(Number(row) + rows)
            return `${colFixed}${c}${rowFixed}${r}`
          }),
    )
    .join('')
}
