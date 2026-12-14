import { describe, expect, it } from 'vitest'
import { inferUnit, type Unit } from './units'
import { parseFormula } from './parse'

const units: Record<string, Unit> = {
  revenue: 'dollar',
  costs: 'dollar',
  profit: 'dollar',
  takeRate: 'percent',
  growth: 'percent',
  orders: undefined,
  deal: undefined, // a Yes/No node
}

function unit(text: string): Unit {
  const parsed = parseFormula(text)
  if (!parsed.ok) throw new Error(parsed.error.message)
  return inferUnit(parsed.expr, (id) => units[id])
}

describe('inferUnit', () => {
  it.each([
    // literals and refs
    ['=5', undefined],
    ['=$5', 'dollar'],
    ['=5%', 'percent'],
    ['=[[revenue]]', 'dollar'],
    ['=-[[revenue]]', 'dollar'],
    // adding
    ['=[[revenue]] - [[costs]]', 'dollar'],
    ['=[[revenue]] + 100', 'dollar'],
    ['=1 + [[growth]]', 'percent'],
    ['=[[revenue]] + [[growth]]', undefined],
    // multiplying
    ['=[[revenue]] * [[takeRate]]', 'dollar'],
    ['=[[revenue]] * 12', 'dollar'],
    ['=[[takeRate]] * [[growth]]', 'percent'],
    ['=[[takeRate]] * 2', 'percent'],
    ['=[[revenue]] * [[costs]]', undefined],
    ['=[[orders]] * 3', undefined],
    // a plain node is a count: a % scales it but it stays a count
    ['=[[orders]] * (1 + [[growth]])', undefined],
    ['=[[orders]] * [[growth]]', undefined],
    ['=[[orders]] * 5%', undefined],
    ['=[[revenue]] * (1 + [[growth]])', 'dollar'],
    ['=5 * 5%', 'percent'],
    // dividing
    ['=[[profit]] / [[revenue]]', 'percent'],
    ['=[[revenue]] / [[orders]]', 'dollar'],
    ['=[[revenue]] / [[takeRate]]', 'dollar'],
    ['=[[takeRate]] / 2', 'percent'],
    ['=[[takeRate]] / [[growth]]', undefined],
    ['=[[orders]] / [[revenue]]', undefined],
    // powers and comparisons are plain, but combine like plain numbers
    ['=(1 + [[growth]]) ^ 5', undefined],
    ['=[[revenue]] * (1 + [[growth]]) ^ 5', 'dollar'],
    ['=[[revenue]] > [[costs]]', undefined],
    // functions
    ['=IF([[deal]], [[revenue]] * 1.1, [[revenue]])', 'dollar'],
    ['=IF([[revenue]] > 0, [[takeRate]], 0)', 'percent'],
    ['=IF([[deal]], [[revenue]], [[growth]])', undefined],
    ['=MAX(0, [[profit]])', 'dollar'],
    ['=MIN([[takeRate]], [[growth]])', 'percent'],
  ] as [string, Unit][])('%s → %s', (text, expected) => {
    expect(unit(text)).toBe(expected)
  })
})
