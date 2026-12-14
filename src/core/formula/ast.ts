import type { NumberUnit } from '../document'

/**
 * A parsed formula, as a tree. Leaves are where values come from: a `number` written in the formula
 * (fixed when parsed) or a `ref` to another node (looked up when evaluated). Everything else
 * combines its children's values.
 *
 * The document stores the formula's text ("=[[revenue]] - [[costs]]"); the tree is derived from it.
 */
export type Expr =
  | { type: 'number'; value: number; unit?: NumberUnit }
  | { type: 'ref'; id: string }
  | { type: 'unary'; op: '-'; arg: Expr }
  | { type: 'binary'; op: BinaryOp; left: Expr; right: Expr }
  | { type: 'call'; fn: FunctionName; args: Expr[] }

export type ArithmeticOp = '+' | '-' | '*' | '/' | '^'
/** Comparisons give 1 (true) or 0 (false). As in Excel, `=` is "equals" and `<>` is "not equal". */
export type ComparisonOp = '<' | '<=' | '>' | '>=' | '=' | '<>'
export type BinaryOp = ArithmeticOp | ComparisonOp

export const COMPARISON_OPS: readonly ComparisonOp[] = ['<', '<=', '>', '>=', '=', '<>']
export const isComparison = (op: BinaryOp): op is ComparisonOp => (COMPARISON_OPS as readonly string[]).includes(op)

/** The functions a formula can call, and how many arguments each takes. */
export const FUNCTIONS = {
  IF: { min: 3, max: 3, usage: 'IF(condition, value if true, value if false)' },
  MIN: { min: 1, max: Infinity, usage: 'MIN(value, …)' },
  MAX: { min: 1, max: Infinity, usage: 'MAX(value, …)' },
  SUM: { min: 1, max: Infinity, usage: 'SUM(value, …)' },
} as const
export type FunctionName = keyof typeof FUNCTIONS

/** The ids of the nodes a formula refers to, each once, in the order they first appear. */
export function refs(expr: Expr): string[] {
  const found = new Set<string>()
  const walk = (e: Expr): void => {
    switch (e.type) {
      case 'number':
        return
      case 'ref':
        found.add(e.id)
        return
      case 'unary':
        return walk(e.arg)
      case 'binary':
        walk(e.left)
        return walk(e.right)
      case 'call':
        return e.args.forEach(walk)
    }
  }
  walk(expr)
  return [...found]
}
