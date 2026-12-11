/**
 * The model's arrows, as the canvas draws them and notes attach to them. Two kinds:
 * - formula: Revenue → Profit because Profit's formula uses Revenue. Derived from the formulas,
 *   never stored, so they can't fall out of step: edit the formula and its arrows follow.
 * - informational: drawn by hand, stored in the document. They show a relationship without a calculation.
 * A hand-drawn arrow that a formula also draws is kept but not drawn twice.
 */
import type { Document, Edge, Node } from './document'
import { refs } from './formula/ast'
import { parseFormula, type ParseResult } from './formula/parse'

export type ModelEdge = Edge & { kind: 'formula' | 'informational' }

export const formulaEdgeId = (from: string, to: string) => `formula:${from}->${to}`

export type FormulaNode = Extract<Node, { kind: 'number' }> & { formula: string }
export const hasFormula = (node: Node): node is FormulaNode => node.kind === 'number' && node.formula !== undefined

// Formulas change only when edited, so each text is parsed once.
const parsed = new Map<string, ParseResult>()
export function parsedFormula(formula: string): ParseResult {
  let result = parsed.get(formula)
  if (!result) {
    result = parseFormula(formula)
    parsed.set(formula, result)
  }
  return result
}

/** The nodes a formula node's formula uses: ones that exist, other than itself. Empty if it doesn't parse. */
export function formulaInputs(doc: Document, node: FormulaNode): string[] {
  const result = parsedFormula(node.formula)
  if (!result.ok) return []
  return refs(result.expr).filter((id) => id !== node.id && doc.model.nodes[id])
}

type Edges = { list: ModelEdge[]; byId: Record<string, ModelEdge> }

// Keyed by the model, which stays the same object while only positions or notes change.
const cache = new WeakMap<Document['model'], Edges>()

function edgesOf(doc: Document): Edges {
  let edges = cache.get(doc.model)
  if (edges) return edges

  const list: ModelEdge[] = []
  const drawn = new Set<string>()
  for (const node of Object.values(doc.model.nodes)) {
    if (!hasFormula(node)) continue
    for (const from of formulaInputs(doc, node)) {
      list.push({ id: formulaEdgeId(from, node.id), from, to: node.id, kind: 'formula' })
      drawn.add(`${from}\n${node.id}`)
    }
  }
  for (const e of Object.values(doc.model.edges)) {
    if (!drawn.has(`${e.from}\n${e.to}`)) list.push({ ...e, kind: 'informational' })
  }

  edges = { list, byId: Object.fromEntries(list.map((e) => [e.id, e])) }
  cache.set(doc.model, edges)
  return edges
}

/** Whether following arrows from `from` leads to `to`. */
export function hasPath(doc: Document, from: string, to: string): boolean {
  const out = new Map<string, string[]>()
  for (const e of modelEdges(doc)) out.set(e.from, [...(out.get(e.from) ?? []), e.to])
  const seen = new Set<string>()
  const stack = [from]
  while (stack.length) {
    const id = stack.pop()!
    if (id === to) return true
    if (seen.has(id)) continue
    seen.add(id)
    stack.push(...(out.get(id) ?? []))
  }
  return false
}

/**
 * Whether an arrow from → to would close a loop. The canvas is kept a DAG: an arrow can't be added
 * if `to` already leads back to `from`, counting every arrow, formula and hand-drawn.
 */
export const createsCycle = (doc: Document, from: string, to: string): boolean => from === to || hasPath(doc, to, from)

/**
 * Whether giving node `id` this formula would close a loop: it uses the node itself, or a node that
 * already leads back to it. (Its current formula's arrows all point into it, so they can't be part of
 * a path out of it; checking against the document as it is is enough.)
 */
export function formulaCreatesCycle(doc: Document, id: string, formula: string): boolean {
  const result = parsedFormula(formula)
  if (!result.ok) return false
  return refs(result.expr).some((input) => doc.model.nodes[input] && createsCycle(doc, input, id))
}

/** Every arrow to draw: formula arrows, then hand-drawn ones that no formula already draws. */
export const modelEdges = (doc: Document): ModelEdge[] => edgesOf(doc).list
export const modelEdge = (doc: Document, id: string): ModelEdge | undefined => edgesOf(doc).byId[id]
