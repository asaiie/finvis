import { describe, expect, it } from 'vitest'
import { editableNumber, formatChange, formatNumber, parseNumber } from './numbers'

/** What a number node shows after the user types `text`. */
function shows(text: string): string | undefined {
  const parsed = parseNumber(text, undefined)
  if (!parsed) return undefined
  return parsed.value === null ? '' : formatNumber(parsed.value, parsed.unit)
}

describe('plain numbers', () => {
  it('accepts commas and shorthand, and shows them rounded to read at a glance', () => {
    expect(parseNumber('3,200,000', undefined)).toEqual({ value: 3_200_000, unit: undefined })
    expect(shows('12k')).toBe('12,000')
    expect(shows('-12.5')).toBe('-12.5')
    expect(shows('520,130,066.35464')).toBe('520M')
    expect(shows('1234.5678')).toBe('1,235')
    expect(shows('0.123456')).toBe('0.123')
  })

  it('rejects anything that is not a number', () => {
    for (const text of ['abc', '$', '1.2.3', '%', '$12%', '12k%']) expect(parseNumber(text, undefined)).toBeUndefined()
  })

  it('clears the value on empty input, keeping the unit', () => {
    expect(parseNumber('', 'dollar')).toEqual({ value: null, unit: 'dollar' })
  })
})

describe('dollars', () => {
  it('abbreviates from a million up, to three significant digits', () => {
    expect(shows('$3,200,000,000')).toBe('$3.2B')
    expect(shows('$3.2B')).toBe('$3.2B')
    expect(shows('$3,200,000,001')).toBe('$3.2B')
    expect(shows('$3,256,000,000')).toBe('$3.26B')
    expect(shows('$6,733,126,449.66')).toBe('$6.73B')
    expect(shows('$538,650,115.97')).toBe('$539M')
    expect(shows('$999,600,000')).toBe('$1B')
    expect(shows('$450M')).toBe('$450M')
  })

  it('shows thousands whole, and cents below that only when there are some', () => {
    expect(shows('$1,500')).toBe('$1,500')
    expect(shows('$1,234.56')).toBe('$1,235')
    expect(shows('$12.5')).toBe('$12.50')
    expect(shows('$121.550067')).toBe('$121.55')
    expect(shows('$0.07')).toBe('$0.07')
    expect(shows('$40')).toBe('$40')
  })

  it('handles negatives either way round', () => {
    expect(shows('-$5,000')).toBe('-$5,000')
    expect(shows('$-3.2b')).toBe('-$3.2B')
  })

  it('edits as the full amount with commas and its $', () => {
    expect(editableNumber(3.2e9, 'dollar')).toBe('$3,200,000,000')
    expect(editableNumber(-5000, 'dollar')).toBe('-$5,000')
    expect(editableNumber(null, 'dollar')).toBe('')
  })
})

describe('percentages', () => {
  it('stores fractions and shows percentages, without floating-point noise', () => {
    expect(parseNumber('12%', undefined)).toEqual({ value: 0.12, unit: 'percent' })
    expect(parseNumber('7%', undefined)).toEqual({ value: 0.07, unit: 'percent' })
    expect(shows('12.5%')).toBe('12.5%')
    expect(shows('0.07%')).toBe('0.07%')
    expect(shows('-5%')).toBe('-5%')
    expect(shows('1,000%')).toBe('1,000%')
    expect(editableNumber(0.125, 'percent')).toBe('12.5%')
  })

  it('shows two decimals, or two significant digits below 1%', () => {
    expect(formatNumber(0.25450235, 'percent')).toBe('25.45%')
    expect(formatNumber(0.0758519, 'percent')).toBe('7.59%')
    expect(formatNumber(0.000123, 'percent')).toBe('0.012%')
    expect(formatNumber(0, 'percent')).toBe('0%')
  })
})

describe('editing a number and saving it unchanged', () => {
  it.each([
    ['12.3456789%', undefined],
    ['7%', undefined],
    ['-0.0000123%', undefined],
    ['1.23456789', undefined],
    ['0.1234567891', undefined],
    ['$12.3456789', undefined],
    ['$3.2B', undefined],
    ['-$1,234,567.891', undefined],
  ] as const)('keeps %s exactly', (typed, unit) => {
    const first = parseNumber(typed, unit)!
    const again = parseNumber(editableNumber(first.value, first.unit), first.unit)!
    expect(again).toEqual(first)
  })
})

describe('formatChange', () => {
  it('is short, rounded and signed', () => {
    expect(formatChange(1e8, 'dollar')).toBe('+$100M')
    expect(formatChange(-1234, 'dollar')).toBe('−$1.23K')
    expect(formatChange(123_456_789, undefined)).toBe('+123M')
    expect(formatChange(0.004, undefined)).toBe('+0.004')
  })

  it('shows percentages in percentage points', () => {
    expect(formatChange(0.025, 'percent')).toBe('+2.5pp')
    expect(formatChange(-0.0007, 'percent')).toBe('−0.07pp')
  })
})
