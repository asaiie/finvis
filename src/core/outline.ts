/**
 * The whole model as a nested list, for the panel beside the canvas: each node with everything that drives it
 * underneath. A node that drives several things is written out in full once; its other places are links to that.
 */
import type { Document } from './document'
import { modelEdges } from './graph'
import { modelTree } from './tree'

export type OutlineItem = {
  id: string
  /** This is a link to where the node is written out in full. */
  link: boolean
  children: OutlineItem[]
}

export type Outline = {
  items: OutlineItem[]
  /** Nodes with no arrows. */
  loose: string[]
  /** Node → the node it's written out under; none for those at the top. */
  parents: Map<string, string>
}

export function outlineOf(doc: Document): Outline {
  // Left to right, as on the canvas, then top to bottom.
  const at = (id: string) => doc.layout[id] ?? { x: 0, y: 0 }
  const ids = Object.keys(doc.model.nodes).sort((a, b) => at(a).x - at(b).x || at(a).y - at(b).y)
  const order = new Map(ids.map((id, i) => [id, i]))
  const tree = modelTree(doc, ids)

  const drivers = new Map<string, string[]>(ids.map((id) => [id, []]))
  for (const e of modelEdges(doc)) if (order.has(e.from)) drivers.get(e.to)?.push(e.from)

  const parents = new Map<string, string>()
  for (const [parent, children] of tree.children) for (const c of children) parents.set(c, parent)

  const inFull = (id: string): OutlineItem => ({
    id,
    link: false,
    children: drivers
      .get(id)!
      .sort((a, b) => order.get(a)! - order.get(b)!)
      .map((d) => (parents.get(d) === id ? inFull(d) : { id: d, link: true, children: [] })),
  })

  // Each result is followed by its ratios (EBIT, then Operating margin); ratios of something further down come last.
  const ratiosOf = (id: string) => [...tree.ratios].filter(([, subject]) => subject === id).map(([ratio]) => ratio)
  const top = tree.roots.flatMap((id) => [id, ...ratiosOf(id)])
  const rest = [...tree.ratios.keys()].filter((id) => !top.includes(id))
  return { items: [...top, ...rest].map(inFull), loose: tree.loose, parents }
}

/**
 * Only the nodes that match, each once, where they're written out in full, with everything above them kept for
 * context. `matches` are the ones that match, from the top of the list down.
 */
export function filterOutline(outline: Outline, matches: (id: string) => boolean): { items: OutlineItem[]; loose: string[]; matches: string[] } {
  const found: string[] = []
  const filter = (items: OutlineItem[]): OutlineItem[] =>
    items.flatMap((item) => {
      if (item.link) return []
      const matched = matches(item.id)
      if (matched) found.push(item.id)
      const children = filter(item.children)
      return matched || children.length ? [{ ...item, children }] : []
    })
  const items = filter(outline.items)
  const loose = outline.loose.filter(matches)
  return { items, loose, matches: [...found, ...loose] }
}
