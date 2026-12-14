import { describe, expect, it } from 'vitest'
import { evaluate, type Evaluated, type Lookup } from './evaluate'
import { parseFormula } from './parse'

const values: Record<string, Evaluated> = {
  revenue: { ok: true, value: 3.2e9 },
  costs: { ok: true, value: 2.9e9 },
  takeRate: { ok: true, value: 0.12 },
  zero: { ok: true, value: 0 },
  yes: { ok: true, value: 1 },
  no: { ok: true, value: 0 },
  empty: { ok: false, error: { kind: 'noValue', nodeId: 'empty' } },
}
const lookup: Lookup = (id) => values[id] ?? { ok: false, error: { kind: 'missingNode', nodeId: id } }

function run(text: string): Evaluated {
  const parsed = parseFormula(text)
  if (!parsed.ok) throw new Error(parsed.error.message)
  return evaluate(parsed.expr, lookup)
}
const value = (text: string) => {
  const r = run(text)
  if (!r.ok) throw new Error(`${text}: ${r.error.kind}`)
  return r.value
}

describe('arithmetic', () => {
  it('calculates from node values', () => {
    expect(value('=[[revenue]] - [[costs]]')).toBe(3e8)
    expect(value('=[[revenue]] * [[takeRate]]')).toBeCloseTo(3.84e8)
    expect(value('=([[revenue]] - [[costs]]) / [[revenue]]')).toBeCloseTo(0.09375)
    expect(value('=-[[costs]]')).toBe(-2.9e9)
  })

  it('follows Excel precedence', () => {
    expect(value('=1 + 2 * 3')).toBe(7)
    expect(value('=-2 ^ 2')).toBe(4)
    expect(value('=2 ^ 3 ^ 2')).toBe(64)
    expect(value('=$100 * (1 + 10%) ^ 2')).toBeCloseTo(121)
  })
})

describe('comparisons and IF', () => {
  it('compares to 1 or 0, ignoring floating-point error', () => {
    expect(value('=[[revenue]] > [[costs]]')).toBe(1)
    expect(value('=[[revenue]] <= [[costs]]')).toBe(0)
    expect(value('=0.1 + 0.2 = 0.3')).toBe(1)
    expect(value('=0.1 + 0.2 < 0.3')).toBe(0)
    expect(value('=0.1 + 0.2 >= 0.3')).toBe(1)
    expect(value('=1 <> 2')).toBe(1)
  })

  it('treats Yes/No as 1/0 and picks a branch', () => {
    expect(value('=IF([[yes]], 10, 20)')).toBe(10)
    expect(value('=IF([[no]], 10, 20)')).toBe(20)
    expect(value('=[[revenue]] * (1 + 5% * [[yes]])')).toBeCloseTo(3.36e9)
    expect(value('=IF([[revenue]] - [[costs]] > 0, 1, 2)')).toBe(1)
  })

  it('only calculates the branch it picks', () => {
    expect(value('=IF([[yes]], 1, 1 / 0)')).toBe(1)
    expect(value('=IF([[no]], [[gone]], 2)')).toBe(2)
  })

  it('MIN and MAX', () => {
    expect(value('=MIN(3, -1, 2)')).toBe(-1)
    expect(value('=MAX([[costs]], [[revenue]])')).toBe(3.2e9)
    expect(value('=MAX(0, [[costs]] - [[revenue]])')).toBe(0)
  })

  it('SUM', () => {
    expect(value('=SUM(3, -1, 2)')).toBe(4)
    expect(value('=sum([[costs]], [[revenue]])')).toBe(3.2e9 + 2.9e9)
    expect(run('=SUM(1, [[empty]])')).toEqual({ ok: false, error: { kind: 'noValue', nodeId: 'empty' } })
  })
})

describe('errors', () => {
  it('dividing by zero', () => {
    expect(run('=[[revenue]] / [[zero]]')).toEqual({ ok: false, error: { kind: 'divideByZero' } })
    expect(run('=0 ^ -1')).toEqual({ ok: false, error: { kind: 'divideByZero' } })
  })

  it('numbers that make no sense', () => {
    expect(run('=(-8) ^ 0.5')).toEqual({ ok: false, error: { kind: 'invalidNumber' } })
    expect(run('=10 ^ 400')).toEqual({ ok: false, error: { kind: 'invalidNumber' } })
  })

  it('passes up what the lookup reports, first error first', () => {
    expect(run('=[[empty]] + 1')).toEqual({ ok: false, error: { kind: 'noValue', nodeId: 'empty' } })
    expect(run('=[[gone]] + [[empty]]')).toEqual({ ok: false, error: { kind: 'missingNode', nodeId: 'gone' } })
    expect(run('=MAX(1, [[empty]])')).toEqual({ ok: false, error: { kind: 'noValue', nodeId: 'empty' } })
    expect(run('=IF([[empty]], 1, 2)')).toEqual({ ok: false, error: { kind: 'noValue', nodeId: 'empty' } })
  })
})
