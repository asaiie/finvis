/**
 * What an edit changed, in the order it spread: the "ripple" the canvas animates.
 *
 * Compares each node's value before and after an edit. Only nodes whose value actually changed take
 * part, so the ripple stops where a change stops having an effect (e.g. at a MAX(0, …) that stays 0).
 *
 * Each changed node gets a step: 0 if none of its inputs changed (usually the node that was edited),
 * otherwise one more than its latest-changing input. So a node lights up one tick after the last of
 * its inputs has, never part-way through (the longest path, not the shortest).
 */
import type { Document } from './document'
import { computeValues, kahn } from './engine'
import { formulaEdgeId, formulaInputs, hasFormula } from './graph'
import type { Unit } from './formula/units'

export type RippleNode = {
  step: number
  /** 'error' if the node can't be calculated after the edit. */
  outcome: 'changed' | 'error'
  /** How much its number went up or down, when it was a number before and after, in the same unit. */
  change?: { by: number; unit: Unit }
}

export type Ripple = {
  nodes: Record<string, RippleNode>
  /** Formula arrows the change travelled along, with the step of the node they leave. */
  edges: Record<string, number>
  /** The highest step. */
  lastStep: number
}

/** A node's value, in a form that can be compared. Text nodes and nodes with no kind don't take part. */
type State = { kind: 'number'; value: number; unit: Unit } | { kind: 'error' } | { kind: 'other'; key: string }

function stateOf(doc: Document, id: string): State | undefined {
  const n = doc.model.nodes[id]
  if (!n) return undefined
  if (n.kind === 'number') {
    if (hasFormula(n)) {
      const r = computeValues(doc)[id]
      return r?.ok ? { kind: 'number', value: r.value, unit: r.unit } : { kind: 'error' }
    }
    return n.value === null ? { kind: 'other', key: 'empty' } : { kind: 'number', value: n.value, unit: n.unit }
  }
  if (n.kind === 'toggle') return { kind: 'other', key: String(n.value) }
  return undefined
}

function same(a: State, b: State): boolean {
  if (a.kind === 'number' && b.kind === 'number') return a.value === b.value && a.unit === b.unit
  if (a.kind === 'other' && b.kind === 'other') return a.key === b.key
  return a.kind === b.kind
}

/** The ripple from `before` to `after`, or undefined if no value changed. */
export function ripple(before: Document, after: Document): Ripple | undefined {
  if (before.model === after.model) return undefined

  const changed = new Map<string, Omit<RippleNode, 'step'>>()
  for (const id of Object.keys(after.model.nodes)) {
    const was = stateOf(before, id)
    const now = stateOf(after, id)
    if (!was || !now || same(was, now)) continue
    const node: Omit<RippleNode, 'step'> = { outcome: now.kind === 'error' ? 'error' : 'changed' }
    if (was.kind === 'number' && now.kind === 'number' && was.unit === now.unit && now.value !== was.value) {
      node.change = { by: now.value - was.value, unit: now.unit }
    }
    changed.set(id, node)
  }
  if (!changed.size) return undefined

  // The changed inputs of each changed node.
  const inputsOf = (id: string): string[] => {
    const n = after.model.nodes[id]
    return hasFormula(n) ? formulaInputs(after, n).filter((i) => changed.has(i)) : []
  }

  const ids = [...changed.keys()]
  const { order, unplaced } = kahn(ids, inputsOf)
  const steps = new Map<string, number>()
  for (const id of order) steps.set(id, Math.max(-1, ...inputsOf(id).map((i) => steps.get(i)!)) + 1)
  // Nodes on a circular reference can't be ordered; they light up last.
  const afterOrdered = Math.max(-1, ...steps.values()) + 1
  for (const id of unplaced) steps.set(id, afterOrdered)

  const nodes: Record<string, RippleNode> = {}
  const edges: Record<string, number> = {}
  for (const id of ids) {
    nodes[id] = { step: steps.get(id)!, ...changed.get(id)! }
    for (const input of inputsOf(id)) edges[formulaEdgeId(input, id)] = steps.get(input)!
  }
  return { nodes, edges, lastStep: Math.max(...steps.values()) }
}
