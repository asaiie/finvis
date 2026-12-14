import type { NumberUnit } from '../document'
import { parseNumber } from '../numbers'
import { COMPARISON_OPS, FUNCTIONS, type BinaryOp, type Expr, type FunctionName } from './ast'

/**
 * Formula text → tree.
 *
 * A formula starts with "=", like in Excel. It can use:
 * - numbers as typed into a node: 5, 2.5, $3.2M, 12%, 450k (no commas: commas separate arguments)
 * - other nodes as [[id]]
 * - + - * / ^, comparisons < <= > >= = <>, and parentheses
 * - IF, MIN, MAX, SUM (any capitalisation)
 *
 * Precedence follows Excel, so formulas imported from Excel mean the same thing here, from tightest:
 *   negation, then ^, then * /, then + -, then comparisons.
 * Two Excel rules that differ from school maths: -2^2 is 4 (negation first), and 2^3^2 is 64 (left to right).
 */

export type ParseResult = { ok: true; expr: Expr } | { ok: false; error: ParseError }
/** What's wrong, and where: `at` is an index into the formula text. */
export type ParseError = { message: string; at: number }

/** The message for a number written with commas, e.g. =$3,200,000 (commas separate arguments in formulas). */
export const NUMBER_COMMA_ERROR = 'Numbers in a formula cannot have commas'

/** Whether a node's input is a formula rather than a value. */
export const isFormula = (text: string): boolean => text.trimStart().startsWith('=')

export function parseFormula(text: string): ParseResult {
  try {
    return { ok: true, expr: new Parser(text).parse() }
  } catch (e) {
    if (e instanceof FormulaSyntaxError) return { ok: false, error: { message: e.message, at: e.at } }
    throw e
  }
}

class FormulaSyntaxError extends Error {
  readonly at: number
  constructor(message: string, at: number) {
    super(message)
    this.at = at
  }
}

// ---------- tokens ----------

type Token =
  | { type: 'number'; value: number; unit?: NumberUnit; at: number }
  | { type: 'ref'; id: string; at: number }
  | { type: 'name'; name: string; at: number }
  | { type: 'op'; op: string; at: number }
  | { type: 'end'; at: number }

// A number literal: optional $, digits, optional K/M/B/T (not the start of a word), optional %.
const NUMBER = /\$?(?:\d+\.?\d*|\.\d+)(?:[kmbt](?![a-z_]))?%?/iy
const NAME = /[a-z_][a-z0-9_]*/iy
const OPS = ['<=', '>=', '<>', '+', '-', '*', '/', '^', '(', ')', ',', '<', '>', '=']

function tokenize(text: string, from: number): Token[] {
  const tokens: Token[] = []
  let i = from
  while (i < text.length) {
    const ch = text[i]
    if (/\s/.test(ch)) {
      i++
      continue
    }

    if (text.startsWith('[[', i)) {
      const close = text.indexOf(']]', i + 2)
      if (close === -1) throw new FormulaSyntaxError('This [[ has no closing ]]', i)
      const id = text.slice(i + 2, close).trim()
      if (!id) throw new FormulaSyntaxError('Empty [[ ]]: put a node inside', i)
      tokens.push({ type: 'ref', id, at: i })
      i = close + 2
      continue
    }

    NUMBER.lastIndex = i
    const number = NUMBER.exec(text)
    if (number) {
      const parsed = parseNumber(number[0], undefined)
      if (!parsed || parsed.value === null) throw new FormulaSyntaxError(`"${number[0]}" isn't a number`, i)
      tokens.push({ type: 'number', value: parsed.value, unit: parsed.unit, at: i })
      i += number[0].length
      continue
    }
    if (ch === '$') throw new FormulaSyntaxError('Expected a number after $', i)

    NAME.lastIndex = i
    const name = NAME.exec(text)
    if (name) {
      tokens.push({ type: 'name', name: name[0], at: i })
      i += name[0].length
      continue
    }

    const op = OPS.find((o) => text.startsWith(o, i))
    if (op) {
      tokens.push({ type: 'op', op, at: i })
      i += op.length
      continue
    }

    throw new FormulaSyntaxError(`Unexpected "${ch}"`, i)
  }
  tokens.push({ type: 'end', at: text.length })
  return tokens
}

// ---------- parser ----------

/** Recursive descent, one function per precedence level, loosest first. */
class Parser {
  private tokens: Token[]
  private pos = 0

  constructor(text: string) {
    const start = text.length - text.trimStart().length
    if (text[start] !== '=') throw new FormulaSyntaxError('A formula starts with =', start)
    this.tokens = tokenize(text, start + 1)
  }

  parse(): Expr {
    if (this.peek().type === 'end') throw new FormulaSyntaxError('The formula is empty', this.peek().at)
    const expr = this.comparison()
    const next = this.peek()
    this.rejectNumberComma()
    if (next.type !== 'end') throw new FormulaSyntaxError(`Unexpected ${describe(next)}`, next.at)
    return expr
  }

  private peek(): Token {
    return this.tokens[this.pos]
  }

  private next(): Token {
    return this.tokens[this.pos++]
  }

  /** Consumes the next token if it's one of `ops`, and returns that operator. */
  private takeOp(ops: readonly string[]): string | undefined {
    const t = this.peek()
    if (t.type === 'op' && ops.includes(t.op)) {
      this.pos++
      return t.op
    }
    return undefined
  }

  private expectOp(op: string, message: string): void {
    if (this.takeOp([op])) return
    this.rejectNumberComma()
    throw new FormulaSyntaxError(message, this.peek().at)
  }

  /** A stray comma straight after a number is almost always a number written with commas, like 3,200. */
  private rejectNumberComma(): void {
    const t = this.peek()
    if (t.type === 'op' && t.op === ',' && this.tokens[this.pos - 1]?.type === 'number') throw new FormulaSyntaxError(NUMBER_COMMA_ERROR, t.at)
  }

  /** Left to right: a op b op c is (a op b) op c. */
  private leftAssoc(ops: readonly string[], operand: () => Expr): Expr {
    let left = operand()
    for (let op = this.takeOp(ops); op; op = this.takeOp(ops)) {
      left = { type: 'binary', op: op as BinaryOp, left, right: operand() }
    }
    return left
  }

  private comparison = (): Expr => this.leftAssoc(COMPARISON_OPS, this.additive)
  private additive = (): Expr => this.leftAssoc(['+', '-'], this.multiplicative)
  private multiplicative = (): Expr => this.leftAssoc(['*', '/'], this.power)
  private power = (): Expr => this.leftAssoc(['^'], this.unary)

  private unary = (): Expr => {
    const op = this.takeOp(['-', '+'])
    if (!op) return this.primary()
    const arg = this.unary()
    if (op === '+') return arg
    // Fold negative literals, so "-5" is just the number -5.
    if (arg.type === 'number') return { ...arg, value: -arg.value }
    return { type: 'unary', op: '-', arg }
  }

  private primary = (): Expr => {
    const t = this.next()
    switch (t.type) {
      case 'number':
        return t.unit ? { type: 'number', value: t.value, unit: t.unit } : { type: 'number', value: t.value }
      case 'ref':
        return { type: 'ref', id: t.id }
      case 'name':
        return this.call(t)
      case 'op':
        if (t.op === '(') {
          const inner = this.comparison()
          this.expectOp(')', 'Expected )')
          return inner
        }
        throw new FormulaSyntaxError(t.op === ')' ? 'Unexpected )' : `Expected a value before "${t.op}"`, t.at)
      case 'end':
        throw new FormulaSyntaxError('The formula ends too soon', t.at)
    }
  }

  private call(t: Extract<Token, { type: 'name' }>): Expr {
    const fn = t.name.toUpperCase()
    if (!(fn in FUNCTIONS)) {
      throw new FormulaSyntaxError(`Unknown name "${t.name}". To use a node, type [[ and pick it`, t.at)
    }
    const spec = FUNCTIONS[fn as FunctionName]
    this.expectOp('(', `Expected ( after ${fn}`)

    const args: Expr[] = []
    if (!this.takeOp([')'])) {
      do args.push(this.comparison())
      while (this.takeOp([',']))
      this.expectOp(')', `Expected , or ) in ${fn}(…)`)
    }
    if (args.length < spec.min || args.length > spec.max) throw new FormulaSyntaxError(`Use ${spec.usage}`, t.at)
    return { type: 'call', fn: fn as FunctionName, args }
  }
}

function describe(t: Token): string {
  switch (t.type) {
    case 'number':
      return 'number'
    case 'ref':
      return '[[node]]'
    case 'name':
      return `"${t.name}"`
    case 'op':
      return `"${t.op}"`
    case 'end':
      return 'end'
  }
}
