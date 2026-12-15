/**
 * The model as a tree: results at the top, what drives them below. Used to lay out imported models and for
 * the outline beside the canvas.
 *
 * A model isn't quite a tree (GTV feeds both revenue and costs), so each node has one place, under one of the
 * things it feeds.
 */
import type { Document } from './document'
import { formulaInputs, hasFormula, modelEdges } from './graph'

/** A line item that describes another rather than being a line of its own: "Growth %", "Margin", "YoY change"… */
export const DESCRIBES_ANOTHER = /growth|%|\byoy\b|y\/y|change|margin|\brate\b/i

export type ModelTree = {
  /** Nodes that feed nothing, other than ratios. */
  roots: string[]
  /** What's placed under each node. */
  children: Map<string, string[]>
  /** Final ratios (Operating margin = EBIT ÷ Revenue) → what they're a ratio of (EBIT). They aren't in `roots`. */
  ratios: Map<string, string>
  /** Nodes with no arrows. */
  loose: string[]
}

/**
 * `ids` sets the order of everything in the tree. A node that feeds several things goes under one it `belongsWith`
 * if there is one, then the nearest the top, then the first in `ids`.
 */
export function modelTree(doc: Document, ids: string[], belongsWith: (id: string, parent: string) => boolean = () => true): ModelTree {
  const order = new Map(ids.map((id, i) => [id, i]))
  const inOrder = (a: string, b: string) => order.get(a)! - order.get(b)!

  const feeds = new Map<string, string[]>(ids.map((id) => [id, []]))
  const linked = new Set<string>()
  for (const e of modelEdges(doc)) {
    if (!order.has(e.from) || !order.has(e.to)) continue
    feeds.get(e.from)!.push(e.to)
    linked.add(e.from).add(e.to)
  }

  // A ratio at the very top isn't the result; what it's a ratio of is. So it doesn't hold anything, as long as
  // everything else it uses has another place to go.
  const ratios = new Map<string, string>()
  for (const id of ids) {
    const n = doc.model.nodes[id]
    if (feeds.get(id)!.length || !hasFormula(n) || !DESCRIBES_ANOTHER.test(n.label)) continue
    const [subject, ...others] = formulaInputs(doc, n)
    if (subject && others.every((o) => feeds.get(o)!.some((to) => to !== id && !ratios.has(to)))) ratios.set(id, subject)
  }

  // What a node feeds is placed before it. Loops aren't allowed on the canvas, but a saved document could have
  // one: anything still being placed is skipped, so a loop is cut rather than followed forever.
  const depth = new Map<string, number>()
  const placing = new Set<string>()
  const children = new Map<string, string[]>(ids.map((id) => [id, []]))
  const roots: string[] = []
  const place = (id: string): number => {
    const known = depth.get(id)
    if (known !== undefined) return known
    placing.add(id)
    const choices = feeds
      .get(id)!
      .filter((to) => !ratios.has(to) && !placing.has(to))
      .map((to) => ({ to, depth: place(to), apart: belongsWith(id, to) ? 0 : 1 }))
      .sort((a, b) => a.apart - b.apart || a.depth - b.depth || inOrder(a.to, b.to))
    placing.delete(id)
    const parent = choices[0]
    depth.set(id, parent ? parent.depth + 1 : 0)
    if (parent) children.get(parent.to)!.push(id)
    else roots.push(id)
    return depth.get(id)!
  }
  for (const id of ids) if (linked.has(id) && !ratios.has(id)) place(id)

  roots.sort(inOrder)
  for (const c of children.values()) c.sort(inOrder)
  return { roots, children, ratios, loose: ids.filter((id) => !linked.has(id)) }
}
