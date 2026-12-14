import type { NumberUnit } from './document'

const SCALES = [
  { suffix: 'T', factor: 1e12 },
  { suffix: 'B', factor: 1e9 },
  { suffix: 'M', factor: 1e6 },
  { suffix: 'K', factor: 1e3 },
]

const plainFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 })
// Dollars show to the cent: a calculated amount like 115.0895 shows as $115.09 (editing shows it in full).
const centsFormat = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const wholeFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
/** Every digit the number has, so saving an edit unchanged gives back exactly the same value. */
const fullFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 })

/**
 * Reads what the user typed into a number node:
 * - "3200000000", "3,200,000,000", "-12.5"
 * - shorthand: "3.2B", "450m", "12k"
 * - dollars: "$3.2B", "-$12.50", "$-12.50" (the "$" makes it a dollar amount)
 * - percentages: "12%", "-0.5%" (the "%" makes it a percentage; no shorthand, and not with "$")
 * Leaving out both "$" and "%" makes it plain.
 * Empty input clears the value and keeps the unit. Returns undefined when it isn't a number, so the edit is rejected.
 */
export function parseNumber(text: string, currentUnit: NumberUnit | undefined): { value: number | null; unit: NumberUnit | undefined } | undefined {
  let s = text.replace(/[,\s]/g, '')
  if (s === '') return { value: null, unit: currentUnit }

  let sign = 1
  if (s.startsWith('-')) {
    sign = -1
    s = s.slice(1)
  }
  const dollar = s.startsWith('$')
  if (dollar) s = s.slice(1)
  if (s.startsWith('-')) {
    sign = -sign
    s = s.slice(1)
  }

  const percent = s.endsWith('%')
  if (percent) {
    if (dollar) return undefined
    s = s.slice(0, -1)
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return undefined
    // Dividing by 100 leaves floating-point error (7 / 100 = 0.07000000000000001); round it off.
    return { value: Math.round(((sign * Number(s)) / 100) * 1e12) / 1e12, unit: 'percent' }
  }

  let factor = 1
  const scale = SCALES.find((sc) => s.toUpperCase().endsWith(sc.suffix))
  if (scale) {
    factor = scale.factor
    s = s.slice(0, -1)
  }

  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return undefined
  const value = sign * Number(s) * factor
  if (!Number.isFinite(value)) return undefined
  // Shorthand multiplies in floating point (3.2 × 1e9); round off the error, keeping cents and below.
  return { value: factor === 1 ? value : Math.round(value * 1e6) / 1e6, unit: dollar ? 'dollar' : undefined }
}

/** The largest K/M/B/T form that says exactly the same amount with at most two decimals, e.g. 3.2B; else undefined. */
function abbreviate(value: number): string | undefined {
  const magnitude = Math.abs(value)
  for (const { suffix, factor } of SCALES) {
    if (magnitude < factor) continue
    const short = Math.round((magnitude / factor) * 100) / 100
    // Tolerance well below a cent, for floating-point error only: anything real (even 1 cent) stays in full.
    if (Math.abs(short * factor - magnitude) < 1e-4) return `${plainFormat.format(short)}${suffix}`
    return undefined
  }
  return undefined
}

const percentShown = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/**
 * A stored fraction as a percentage, e.g. 0.125 → "12.5%". Shown to 2 decimals (a calculated margin
 * like 0.19495122 shows as 19.5%); in full when `exact`, for editing, so saving it unchanged keeps it.
 */
function percentString(value: number, exact = false): string {
  // Multiplying by 100 leaves floating-point error (0.07 × 100 = 7.000000000000001); round it off.
  // For editing, parseNumber keeps fractions to 12 decimals, so a percentage needs 10 (rounding there only removes floating-point error).
  const percent = exact ? Math.round(value * 100 * 1e10) / 1e10 : Math.round(value * 100 * 1e6) / 1e6
  return `${(exact ? fullFormat : percentShown).format(percent)}%`
}

/** How a number node shows its value: "$3.2B", "$3,200,000,001", "$12.50", "$1,234", "12.5%", or plain "3,200,000". */
export function formatNumber(value: number, unit: NumberUnit | undefined): string {
  if (unit === 'percent') return percentString(value)
  if (unit !== 'dollar') return plainFormat.format(value)
  const sign = value < 0 ? '-' : ''
  const magnitude = Math.abs(value)
  const short = abbreviate(magnitude)
  if (short) return `${sign}$${short}`
  // Cents only when the amount has them.
  const full = Number.isInteger(magnitude) ? wholeFormat.format(magnitude) : centsFormat.format(magnitude)
  return `${sign}$${full}`
}

const twoDecimals = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 })

/**
 * How a calculated value shows: rounded for reading, since nobody typed it. A million or more is
 * abbreviated to 2 decimals ("$46.37B", "402.91M"); below that, dollars show to the cent and plain
 * numbers to 2 decimals; percentages to 2 decimals. (The exact value is in the node's tooltip.)
 */
export function formatCalculated(value: number, unit: NumberUnit | undefined): string {
  if (unit === 'percent') return percentString(value)
  const sign = value < 0 ? '-' : ''
  const dollar = unit === 'dollar' ? '$' : ''
  const magnitude = Math.abs(value)
  // The largest scale it's at least 1 of, after rounding (so 999,999,999.6 is $1B, not $1,000M).
  for (const { suffix, factor } of SCALES) {
    if (factor < 1e6) break
    const short = Math.round((magnitude / factor) * 100) / 100
    if (short >= 1) return `${sign}${dollar}${twoDecimals.format(short)}${suffix}`
  }
  return unit === 'dollar' ? formatNumber(value, unit) : twoDecimals.format(value)
}

/** What the input starts with when editing: the full amount with commas, and its "$" or "%" so saving it unchanged keeps the unit. */
export function editableNumber(value: number | null, unit: NumberUnit | undefined): string {
  if (value === null) return ''
  if (unit === 'percent') return percentString(value, true)
  const sign = value < 0 ? '-' : ''
  return unit === 'dollar' ? `${sign}$${fullFormat.format(Math.abs(value))}` : fullFormat.format(value)
}

const compactFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
const pointsFormat = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 })

/**
 * How much a value changed, short and rounded, for a passing glance: "+$100M", "−$1.23K", "+2.5pp", "+1.2K".
 * Percentages change in percentage points (12% → 14.5% is +2.5pp), since "+2.5%" would read as relative.
 */
export function formatChange(by: number, unit: NumberUnit | undefined): string {
  const sign = by < 0 ? '−' : '+'
  const size = Math.abs(by)
  if (unit === 'percent') return `${sign}${pointsFormat.format(Math.round(size * 100 * 1e9) / 1e9)}pp`
  return `${sign}${unit === 'dollar' ? '$' : ''}${compactFormat.format(size)}`
}
