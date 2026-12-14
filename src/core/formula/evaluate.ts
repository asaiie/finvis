import type { Expr, ComparisonOp } from './ast'

/**
 * Why a formula has no value. The first two come from the arithmetic itself; the rest from what a
 * [[ref]] points to, as reported by the lookup the caller (the engine) passes in.
 */
export type FormulaError =
  | { kind: 'divideByZero' }
  | { kind: 'invalidNumber' } // e.g. a negative number to a fractional power, or too large to represent
  | { kind: 'missingNode'; nodeId: string } // the node was deleted
  | { kind: 'noValue'; nodeId: string } // the node has no value yet
  | { kind: 'notNumber'; nodeId: string } // a text node
  | { kind: 'inputError'; nodeId: string } // a formula node that has an error of its own

export type Evaluated = { ok: true; value: number } | { ok: false; error: FormulaError }

/** A node's current value as a number. Yes/No nodes are 1 and 0. */
export type Lookup = (id: string) => Evaluated

const ok = (value: number): Evaluated => ({ ok: true, value })
const fail = (error: FormulaError): Evaluated => ({ ok: false, error })

/**
 * Calculates a formula from the current values of the nodes it refers to.
 * The first error met wins and is passed up. IF only calculates the branch it picks, so an error in
 * the other branch doesn't matter.
 */
export function evaluate(expr: Expr, lookup: Lookup): Evaluated {
  switch (expr.type) {
    case 'number':
      return ok(expr.value)

    case 'ref':
      return lookup(expr.id)

    case 'unary': {
      const arg = evaluate(expr.arg, lookup)
      return arg.ok ? ok(-arg.value) : arg
    }

    case 'binary': {
      const left = evaluate(expr.left, lookup)
      if (!left.ok) return left
      const right = evaluate(expr.right, lookup)
      if (!right.ok) return right
      const a = left.value
      const b = right.value
      switch (expr.op) {
        case '+':
          return finite(a + b)
        case '-':
          return finite(a - b)
        case '*':
          return finite(a * b)
        case '/':
          return b === 0 ? fail({ kind: 'divideByZero' }) : finite(a / b)
        case '^':
          return a === 0 && b < 0 ? fail({ kind: 'divideByZero' }) : finite(a ** b)
        default:
          return ok(compare(expr.op, a, b) ? 1 : 0)
      }
    }

    case 'call': {
      if (expr.fn === 'IF') {
        const condition = evaluate(expr.args[0], lookup)
        if (!condition.ok) return condition
        return evaluate(condition.value !== 0 ? expr.args[1] : expr.args[2], lookup)
      }
      const values: number[] = []
      for (const arg of expr.args) {
        const v = evaluate(arg, lookup)
        if (!v.ok) return v
        values.push(v.value)
      }
      if (expr.fn === 'SUM') return finite(values.reduce((a, b) => a + b, 0))
      return ok(expr.fn === 'MIN' ? Math.min(...values) : Math.max(...values))
    }
  }
}

function finite(value: number): Evaluated {
  return Number.isFinite(value) ? ok(value) : fail({ kind: 'invalidNumber' })
}

/**
 * Equal within floating-point error, so 0.1 + 0.2 = 0.3 is true (Excel does the same by comparing
 * to 15 significant digits). The ordering comparisons agree with it: equal values are not "<".
 */
function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b))
}

function compare(op: ComparisonOp, a: number, b: number): boolean {
  const equal = nearlyEqual(a, b)
  switch (op) {
    case '=':
      return equal
    case '<>':
      return !equal
    case '<':
      return !equal && a < b
    case '<=':
      return equal || a < b
    case '>':
      return !equal && a > b
    case '>=':
      return equal || a > b
  }
}
