/**
 * Where an imported model's nodes go: a tree read from the top down, like the sample's. Results are at the
 * top, each node is centred over what drives it, one row per level, and sections stand apart.
 *
 * Each node has one place (see modelTree), and its other arrows run across.
 */
import type { Document, Position } from '../core/document'
import { computeValues } from '../core/engine'
import { formatCalculated, formatNumber } from '../core/numbers'
import { modelTree } from '../core/tree'

export const NODE_HEIGHT = 62
const ROW = 150
const GAP = 50
/** Between sections (Revenue | Costs), and between trees that share nothing. */
const SECTION_GAP = 280
const LOOSE_PER_ROW = 5

/** Roughly how wide a node is drawn: at least 160px, wider for a long name or value. */
function widthOf(label: string, shown: string): number {
  return Math.max(160, Math.round(label.length * 7) + 30, Math.round(shown.length * 9.5) + 50) // 50: and the "=" badge
}

/** Part of the tree already arranged: node centres, relative to each other. */
type Block = { root: string; nodes: { id: string; x: number; depth: number }[] }

/**
 * `ids` are the line items in sheet order, which is also the order of siblings. `groups` gives the top-left
 * corner of each section, for its heading; a section scattered around the tree has none.
 */
export function layOut(
  doc: Document,
  ids: string[],
  sectionOf: Map<string, number>,
): { positions: Record<string, Position>; groups: Map<number, Position> } {
  const computed = computeValues(doc)
  const width = new Map(
    ids.map((id) => {
      const n = doc.model.nodes[id]
      const r = computed[id]
      const shown = r?.ok ? formatCalculated(r.value, r.unit) : n.kind === 'number' && n.value !== null ? formatNumber(n.value, n.unit) : ''
      return [id, widthOf(n.label, shown)]
    }),
  )
  // A ratio at the very top (Operating margin) goes beside what it's a ratio of. Sections are kept together.
  const { roots, children, ratios, loose } = modelTree(doc, ids, (id, parent) => sectionOf.get(id) === sectionOf.get(parent))

  /** In sheet order, each followed by its ratios. */
  const inOrder = (siblings: string[]) =>
    siblings.flatMap((id) => [id, ...[...ratios].filter(([, subject]) => subject === id).map(([ratio]) => ratio)])

  // ---------- positions ----------

  const left = (n: { id: string; x: number }) => n.x - width.get(n.id)! / 2
  const right = (n: { id: string; x: number }) => n.x + width.get(n.id)! / 2

  /** Side by side, left to right, as close as their rows allow; sections and separate trees keep wholly clear of each other. */
  const sideBySide = (blocks: Block[], separate: boolean): Block['nodes'] => {
    const placed: Block['nodes'] = []
    blocks.forEach((block, i) => {
      let shift = 0
      if (i > 0) {
        const apart = !ratios.has(block.root) && (separate || sectionOf.get(block.root) !== sectionOf.get(blocks[i - 1].root))
        shift = apart
          ? Math.max(...placed.map(right)) + SECTION_GAP - Math.min(...block.nodes.map(left))
          : Math.max(
              ...block.nodes.flatMap((n) => placed.filter((p) => p.depth === n.depth).map((p) => right(p) + GAP - left(n))),
            )
      }
      placed.push(...block.nodes.map((n) => ({ ...n, x: n.x + shift })))
    })
    return placed
  }

  const arrange = (id: string, d: number): Block => {
    const under = inOrder(children.get(id)!)
    const below = sideBySide(under.map((c) => arrange(c, d + 1)), false)
    const centres = below.filter((n) => n.depth === d + 1).map((n) => n.x)
    const x = centres.length ? (Math.min(...centres) + Math.max(...centres)) / 2 : 0
    return { root: id, nodes: [{ id, x, depth: d }, ...below] }
  }

  const tree = sideBySide(inOrder(roots).map((id) => arrange(id, 0)), true)
  const start = tree.length ? Math.min(...tree.map(left)) : 0
  const positions: Record<string, Position> = {}
  for (const n of tree) positions[n.id] = { x: Math.round(left(n) - start), y: n.depth * ROW }

  // ---------- sections ----------

  // A heading goes over its section where most of it is together: the largest part joined up within the tree.
  const groups = new Map<number, Position>()
  const top = new Map<string, string>() // node → the topmost node of its part
  const parts = new Map<string, string[]>()
  const collect = (id: string, partTop: string) => {
    top.set(id, partTop)
    parts.set(partTop, [...(parts.get(partTop) ?? []), id])
    for (const c of inOrder(children.get(id)!)) collect(c, sectionOf.get(c) === sectionOf.get(id) ? partTop : c)
  }
  for (const root of inOrder(roots)) collect(root, root)
  for (const section of new Set(sectionOf.values())) {
    const members = [...top.keys()].filter((id) => sectionOf.get(id) === section)
    const part = [...parts.values()].find((p) => sectionOf.get(p[0]) === section && p.length * 2 > members.length)
    if (part) groups.set(section, { x: Math.min(...part.map((id) => positions[id].x)), y: Math.min(...part.map((id) => positions[id].y)) })
  }

  // ---------- line items connected to nothing ----------

  // In sheet order, in rows under the tree.
  const bottom = tree.length ? Math.max(...tree.map((n) => n.depth)) * ROW + ROW : 0
  for (let i = 0; i < loose.length; i += LOOSE_PER_ROW) {
    let x = 0
    for (const id of loose.slice(i, i + LOOSE_PER_ROW)) {
      positions[id] = { x, y: bottom + (i / LOOSE_PER_ROW) * (NODE_HEIGHT + 30) }
      x += width.get(id)! + GAP
    }
  }
  return { positions, groups }
}
