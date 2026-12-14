import type { NumberUnit } from '../document'
import { isComparison, type Expr } from './ast'

/** How a calculated value is shown: as dollars, as a percentage, or plain (undefined). */
export type Unit = NumberUnit | undefined

/** A node's unit. Yes/No nodes are plain. */
export type UnitOf = (id: string) => Unit

/**
 * Works out how to show a formula's result from the units of what goes into it, the way a person
 * would read it:
 *   $ + $ → $        Revenue - Costs
 *   $ × % → $        Revenue × Take rate
 *   $ ÷ $ → %        Profit ÷ Revenue (a margin)
 *   $ ÷ n → $        Revenue ÷ Orders (per order)
 *   $ ÷ % → $        Revenue ÷ Take rate (grossing up)
 *   % × % → %        Take rate × Share
 * A plain number takes on the unit of what it's combined with (1 + Growth is a %, Price × 12 is $).
 * Anything unclear ($ + %, $ × $, powers, comparisons) is plain.
 */
export function inferUnit(expr: Expr, unitOf: UnitOf): Unit {
  switch (expr.type) {
    case 'number':
      return expr.unit
    case 'ref':
      return unitOf(expr.id)
    case 'unary':
      return inferUnit(expr.arg, unitOf)
    case 'binary': {
      if (isComparison(expr.op) || expr.op === '^') return undefined
      const a = inferUnit(expr.left, unitOf)
      const b = inferUnit(expr.right, unitOf)
      if (expr.op === '+' || expr.op === '-') return combine(a, b)
      if (expr.op === '*') return multiply(a, b)
      return divide(a, b)
    }
    case 'call': {
      // IF: the unit its two possible results agree on. MIN, MAX, SUM: the unit their arguments agree on.
      const results = expr.fn === 'IF' ? expr.args.slice(1) : expr.args
      return results.map((e) => inferUnit(e, unitOf)).reduce(combine)
    }
  }
}

/** Two values added, or either one of them: the same unit, or the other's if one is plain. */
function combine(a: Unit, b: Unit): Unit {
  if (a === b) return a
  if (a === undefined) return b
  if (b === undefined) return a
  return undefined // $ and %
}

function multiply(a: Unit, b: Unit): Unit {
  if (a === 'dollar' && b === 'dollar') return undefined
  if (a === 'dollar' || b === 'dollar') return 'dollar'
  if (a === 'percent' || b === 'percent') return 'percent'
  return undefined
}

function divide(a: Unit, b: Unit): Unit {
  if (a === 'dollar') return b === 'dollar' ? 'percent' : 'dollar'
  if (a === 'percent') return b === undefined ? 'percent' : undefined
  return undefined
}
