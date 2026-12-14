import { describe, expect, it } from 'vitest'
import { isFormula, parseFormula } from './parse'
import { refs, type Expr } from './ast'

function parse(text: string): Expr {
  const result = parseFormula(text)
  if (!result.ok) throw new Error(`${text}: ${result.error.message} at ${result.error.at}`)
  return result.expr
}

function error(text: string) {
  const result = parseFormula(text)
  if (result.ok) throw new Error(`${text} parsed, but shouldn't`)
  return result.error
}

/** The tree written back out with full parentheses, to check structure at a glance. */
function show(e: Expr): string {
  switch (e.type) {
    case 'number':
      return `${e.value}${e.unit === 'dollar' ? '$' : e.unit === 'percent' ? '%' : ''}`
    case 'ref':
      return `[${e.id}]`
    case 'unary':
      return `(-${show(e.arg)})`
    case 'binary':
      return `(${show(e.left)} ${e.op} ${show(e.right)})`
    case 'call':
      return `${e.fn}(${e.args.map(show).join(', ')})`
  }
}
const shape = (text: string) => show(parse(text))

describe('isFormula', () => {
  it('is anything starting with =', () => {
    expect([isFormula('=1'), isFormula('  = 1'), isFormula('1'), isFormula('$3M'), isFormula('')]).toEqual([true, true, false, false, false])
  })
})

describe('values', () => {
  it('reads numbers the way a node does', () => {
    expect(parse('=5')).toEqual({ type: 'number', value: 5 })
    expect(parse('=$3.2M')).toEqual({ type: 'number', value: 3_200_000, unit: 'dollar' })
    expect(parse('=12%')).toEqual({ type: 'number', value: 0.12, unit: 'percent' })
    expect(parse('=450k')).toEqual({ type: 'number', value: 450_000 })
    expect(parse('=.5')).toEqual({ type: 'number', value: 0.5 })
  })

  it('reads [[refs]] as node ids', () => {
    expect(parse('=[[revenue]]')).toEqual({ type: 'ref', id: 'revenue' })
    expect(parse('=[[ node-1a2b ]]')).toEqual({ type: 'ref', id: 'node-1a2b' })
  })

  it('folds a minus into a number', () => {
    expect(parse('=-5')).toEqual({ type: 'number', value: -5 })
    expect(parse('=-$5')).toEqual({ type: 'number', value: -5, unit: 'dollar' })
    expect(shape('=-[[a]]')).toBe('(-[a])')
    expect(shape('=+[[a]]')).toBe('[a]')
  })

  it('ignores spaces', () => {
    expect(shape('  =  [[a]]  *  2 ')).toBe('([a] * 2)')
  })
})

describe('precedence (as in Excel)', () => {
  it('* / before + -, left to right', () => {
    expect(shape('=1 + 2 * 3')).toBe('(1 + (2 * 3))')
    expect(shape('=1 - 2 - 3')).toBe('((1 - 2) - 3)')
    expect(shape('=8 / 4 / 2')).toBe('((8 / 4) / 2)')
    expect(shape('=(1 + 2) * 3')).toBe('((1 + 2) * 3)')
  })

  it('^ before * /, and left to right like Excel', () => {
    expect(shape('=2 * 3 ^ 2')).toBe('(2 * (3 ^ 2))')
    expect(shape('=2 ^ 3 ^ 2')).toBe('((2 ^ 3) ^ 2)')
  })

  it('negation before ^, like Excel', () => {
    expect(shape('=-2 ^ 2')).toBe('(-2 ^ 2)')
    expect(shape('=-[[a]] ^ 2')).toBe('((-[a]) ^ 2)')
    expect(shape('=2 ^ -1')).toBe('(2 ^ -1)')
  })

  it('comparisons last', () => {
    expect(shape('=[[a]] + 1 > [[b]] * 2')).toBe('(([a] + 1) > ([b] * 2))')
    expect(shape('=[[a]] <> 0')).toBe('([a] <> 0)')
    expect(shape('=[[a]] <= 0')).toBe('([a] <= 0)')
    expect(shape('=[[a]] = [[b]]')).toBe('([a] = [b])')
  })
})

describe('functions', () => {
  it('IF, MIN, MAX in any capitalisation', () => {
    expect(shape('=IF([[deal]], [[base]] * 1.1, [[base]])')).toBe('IF([deal], ([base] * 1.1), [base])')
    expect(shape('=min(1, 2, 3)')).toBe('MIN(1, 2, 3)')
    expect(shape('=Max([[a]])')).toBe('MAX([a])')
    expect(shape('=MAX(MIN([[a]], 10), 0)')).toBe('MAX(MIN([a], 10), 0)')
  })

  it('checks the number of arguments', () => {
    expect(error('=IF(1, 2)')).toEqual({ message: 'Use IF(condition, value if true, value if false)', at: 1 })
    expect(error('=MIN()').message).toBe('Use MIN(value, …)')
  })
})

describe('errors say what and where', () => {
  it.each([
    ['5', 'A formula starts with =', 0],
    ['=', 'The formula is empty', 1],
    ['=1 +', 'The formula ends too soon', 4],
    ['=(1 + 2', 'Expected )', 7],
    ['=1 + 2)', 'Unexpected ")"', 6],
    ['=* 2', 'Expected a value before "*"', 1],
    ['=[[a]] [[b]]', 'Unexpected [[node]]', 7],
    ['=[[a', 'This [[ has no closing ]]', 1],
    ['=[[ ]]', 'Empty [[ ]]: put a node inside', 1],
    ['=revenue * 2', 'Unknown name "revenue". To use a node, type [[ and pick it', 1],
    ['=AVERAGE(1)', 'Unknown name "AVERAGE". To use a node, type [[ and pick it', 1],
    ['=MAX 1', 'Expected ( after MAX', 5],
    ['=MAX(1 2)', 'Expected , or ) in MAX(…)', 7],
    ['=$x', 'Expected a number after $', 1],
    ['=$12%', '"$12%" isn\'t a number', 1],
    ['=1,000', 'Numbers in a formula cannot have commas', 2],
    ['= $3,200,000,000 + 1', 'Numbers in a formula cannot have commas', 4],
    ['=(1,000 + 2)', 'Numbers in a formula cannot have commas', 3],
    ['=[[a]], 2', 'Unexpected ","', 6],
    ['=2 & 3', 'Unexpected "&"', 3],
  ])('%s', (text, message, at) => {
    expect(error(text)).toEqual({ message, at })
  })
})

describe('refs', () => {
  it('lists each node once, in order of appearance', () => {
    expect(refs(parse('=[[b]] * [[a]] + IF([[c]] > 0, [[a]], -[[d]])'))).toEqual(['b', 'a', 'c', 'd'])
    expect(refs(parse('=1 + 2'))).toEqual([])
  })
})
