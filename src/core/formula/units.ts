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
 *   n × % → n        Orders × (1 + Growth): still a number of orders
 *   $ ÷ $ → %        Profit ÷ Revenue (a margin)
 *   $ ÷ n → $        Revenue ÷ Orders (per order)
 *   $ ÷ % → $        Revenue ÷ Take rate (grossing up)
 *   % × % → %        Take rate × Share
 * A number typed into the formula takes on the unit of what it's combined with (1 + Growth is a %,
 * Price × 12 is $, Take rate × 2 is %). A plain node, like Orders, is a count, and stays one.
 * Anything unclear ($ + %, $ × $, powers, comparisons) is plain.
 */
export function inferUnit(expr: Expr, unitOf: UnitOf): Unit {
  const unit = infer(expr, unitOf)
  return unit === SCALE ? undefined : unit
}

/** A number typed into a formula (or a power or comparison): no unit of its own, so it takes the other side's. */
const SCALE = 'scale'
/** A unit while working it out: a node's unit (plain meaning a count), or a scale. */
type Inferred = Unit | typeof SCALE

function infer(expr: Expr, unitOf: UnitOf): Inferred {
  switch (expr.type) {
    case 'number':
      return expr.unit ?? SCALE
    case 'ref':
      return unitOf(expr.id)
    case 'unary':
      return infer(expr.arg, unitOf)
    case 'binary': {
      if (isComparison(expr.op) || expr.op === '^') return SCALE
      const a = infer(expr.left, unitOf)
      const b = infer(expr.right, unitOf)
      if (expr.op === '+' || expr.op === '-') return combine(a, b)
      if (expr.op === '*') return multiply(a, b)
      return divide(a, b)
    }
    case 'call': {
      // IF: the unit its two possible results agree on. MIN, MAX, SUM: the unit their arguments agree on.
      const results = expr.fn === 'IF' ? expr.args.slice(1) : expr.args
      return results.map((e) => infer(e, unitOf)).reduce(combine)
    }
  }
}

/** Two values added, or either one of them: the same unit, or the other's if one is a scale or plain. */
function combine(a: Inferred, b: Inferred): Inferred {
  if (a === b) return a
  if (a === SCALE) return b
  if (b === SCALE) return a
  if (a === undefined) return b
  if (b === undefined) return a
  return undefined // $ and %
}

function multiply(a: Inferred, b: Inferred): Inferred {
  if (a === SCALE) return b
  if (b === SCALE) return a
  if (a === 'dollar' && b === 'dollar') return undefined
  if (a === 'dollar' || b === 'dollar') return 'dollar'
  if (a === 'percent' && b === 'percent') return 'percent'
  return undefined // a count times a % (or a count) is still a count
}

function divide(a: Inferred, b: Inferred): Inferred {
  if (b === SCALE) return a
  if (a === 'dollar') return b === 'dollar' ? 'percent' : 'dollar'
  if (a === 'percent') return b === undefined ? 'percent' : undefined
  return undefined
}
