/**
 * The calculation engine: the value of every formula node, from the document.
 *
 * 1. Order: a formula can only be calculated after the formulas it uses. Kahn's algorithm sorts
 *    the formula nodes so each comes after its inputs: repeatedly take a node none of whose inputs
 *    are still waiting.
 * 2. Cycles: nodes Kahn's algorithm can't place are on a circular reference (A uses B, B uses A) or
 *    depend on one. Those on the cycle get a "circular reference" error; the rest are sorted again
 *    without them, and get an error naming their broken input.
 * 3. Calculate each formula once, in that order, along with its unit. Results keep 15 significant
 *    digits, like Excel, so floating-point error doesn't show.
 *
 * Everything is recalculated on every change to the model. Results are cached per model object,
 * so moving things around doesn't recalculate.
 */
import type { Document } from './document'
import { refs } from './formula/ast'
import { evaluate, type Evaluated, type FormulaError, type Lookup } from './formula/evaluate'
import type { ParseError } from './formula/parse'
import { inferUnit, type Unit, type UnitOf } from './formula/units'
import { hasFormula, parsedFormula } from './graph'

export type NodeError = FormulaError | ({ kind: 'syntax' } & ParseError) | { kind: 'cycle' }
export type Computed = { ok: true; value: number; unit: Unit } | { ok: false; error: NodeError }

const cache = new WeakMap<Document['model'], Record<string, Computed>>()

/** The result of every formula node, by id. Nodes without a formula aren't included. */
export function computeValues(doc: Document): Record<string, Computed> {
  let results = cache.get(doc.model)
  if (!results) {
    results = compute(doc.model)
    cache.set(doc.model, results)
  }
  return results
}

function compute(model: Document['model']): Record<string, Computed> {
  const { nodes } = model
  const formulas = Object.values(nodes).filter(hasFormula)
  const parsed = new Map(formulas.map((n) => [n.id, parsedFormula(n.formula)]))

  // The formula nodes each formula uses. (Plain values need no calculating, so they don't count.)
  const inputs = new Map(
    formulas.map((n) => {
      const p = parsed.get(n.id)!
      return [n.id, p.ok ? refs(p.expr).filter((id) => parsed.has(id)) : []]
    }),
  )

  const first = kahn([...parsed.keys()], (id) => inputs.get(id)!)
  const waiting = new Set(first.unplaced)
  const onCycle = new Set(first.unplaced.filter((id) => reachesItself(id, (n) => inputs.get(n)!.filter((m) => waiting.has(m)))))
  const second = kahn(
    first.unplaced.filter((id) => !onCycle.has(id)),
    (id) => inputs.get(id)!.filter((m) => !onCycle.has(m)),
  )

  const results: Record<string, Computed> = {}
  for (const id of onCycle) results[id] = { ok: false, error: { kind: 'cycle' } }

  const lookup: Lookup = (id) => {
    const n = nodes[id]
    if (!n) return fail({ kind: 'missingNode', nodeId: id })
    switch (n.kind) {
      case 'number':
        if (n.formula !== undefined) {
          const r = results[id]
          return r?.ok ? ok(r.value) : fail({ kind: 'inputError', nodeId: id })
        }
        return n.value === null ? fail({ kind: 'noValue', nodeId: id }) : ok(n.value)
      case 'toggle':
        return n.value === null ? fail({ kind: 'noValue', nodeId: id }) : ok(n.value ? 1 : 0)
      case 'text':
        return fail({ kind: 'notNumber', nodeId: id })
      case null:
        return fail({ kind: 'noValue', nodeId: id })
    }
  }
  const unitOf: UnitOf = (id) => {
    const n = nodes[id]
    if (n?.kind !== 'number') return undefined
    if (n.formula === undefined) return n.unit
    const r = results[id]
    return r?.ok ? r.unit : undefined
  }

  for (const id of [...first.order, ...second.order]) {
    const p = parsed.get(id)!
    if (!p.ok) {
      results[id] = { ok: false, error: { kind: 'syntax', ...p.error } }
      continue
    }
    const value = evaluate(p.expr, lookup)
    results[id] = value.ok ? { ok: true, value: toSignificant(value.value), unit: inferUnit(p.expr, unitOf) } : value
  }
  return results
}

const ok = (value: number): Evaluated => ({ ok: true, value })

/**
 * Rounds off floating-point error by keeping 15 significant digits, as Excel does: 100 × 1.1 is
 * 110.00000000000001 in floating point, which would show as $110.00 instead of $110.
 */
const toSignificant = (value: number): number => Number(value.toPrecision(15))
const fail = (error: FormulaError): Evaluated => ({ ok: false, error })

/**
 * Kahn's algorithm: orders `ids` so each comes after its inputs (`inputsOf`, which must only name ids
 * in `ids`). What can't be placed is on, or depends on, a cycle.
 */
export function kahn(ids: string[], inputsOf: (id: string) => string[]): { order: string[]; unplaced: string[] } {
  const waitingOn = new Map<string, number>()
  const usedBy = new Map<string, string[]>(ids.map((id) => [id, []]))
  for (const id of ids) {
    const inputs = new Set(inputsOf(id))
    waitingOn.set(id, inputs.size)
    for (const input of inputs) usedBy.get(input)!.push(id)
  }

  const ready = ids.filter((id) => waitingOn.get(id) === 0)
  const order: string[] = []
  while (ready.length) {
    const id = ready.shift()!
    order.push(id)
    for (const user of usedBy.get(id)!) {
      const left = waitingOn.get(user)! - 1
      waitingOn.set(user, left)
      if (left === 0) ready.push(user)
    }
  }
  const placed = new Set(order)
  return { order, unplaced: ids.filter((id) => !placed.has(id)) }
}

/** Whether following inputs from `start` leads back to `start`. */
function reachesItself(start: string, inputsOf: (id: string) => string[]): boolean {
  const seen = new Set<string>()
  const stack = [...inputsOf(start)]
  while (stack.length) {
    const id = stack.pop()!
    if (id === start) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...inputsOf(id))
  }
  return false
}

/** An error in words: a few words for the node itself, and a sentence for its tooltip. */
export function describeError(error: NodeError, doc: Document): { short: string; long: string } {
  const name = (id: string) => doc.model.nodes[id]?.label || 'Untitled node'
  switch (error.kind) {
    case 'syntax':
      return { short: 'Formula error', long: error.message }
    case 'cycle':
      return { short: 'Circular reference', long: 'This formula depends on itself, through the nodes it uses.' }
    case 'divideByZero':
      return { short: 'Divide by zero', long: 'The formula divides by zero.' }
    case 'invalidNumber':
      return { short: 'Invalid number', long: "The result isn't a valid number (too large, or a negative number to a fractional power)." }
    case 'missingNode':
      return { short: 'Missing node', long: 'The formula uses a node that no longer exists.' }
    case 'noValue':
      return { short: `${name(error.nodeId)} has no value`, long: `${name(error.nodeId)} has no value yet.` }
    case 'notNumber':
      return { short: `${name(error.nodeId)} isn't a number`, long: `${name(error.nodeId)} is a text node, so it can't be used in a calculation.` }
    case 'inputError':
      return { short: `${name(error.nodeId)} has an error`, long: `${name(error.nodeId)} can't be calculated, so this can't either.` }
  }
}
