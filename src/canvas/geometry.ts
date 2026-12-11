import type { InternalNode, XYPosition } from '@xyflow/react'

/** A box on the canvas, in canvas coordinates. */
export type Rect = { x: number; y: number; width: number; height: number }

export function nodeRect(node: InternalNode): Rect {
  const { x, y } = node.internals.positionAbsolute
  return { x, y, width: node.measured.width ?? 0, height: node.measured.height ?? 0 }
}

export function rectCenter(r: Rect): XYPosition {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}

/** Where the line from the box's centre toward `toward` crosses the box's border. */
export function rectBorderPoint(r: Rect, toward: XYPosition): XYPosition {
  const c = rectCenter(r)
  const dx = toward.x - c.x
  const dy = toward.y - c.y
  if ((dx === 0 && dy === 0) || r.width === 0 || r.height === 0) return c
  const scale = 1 / Math.max(Math.abs(dx) / (r.width / 2), Math.abs(dy) / (r.height / 2))
  return { x: c.x + dx * scale, y: c.y + dy * scale }
}

/** End points of a straight line between the borders of two boxes, each aimed at the other's centre. */
export function rectBorderToBorder(source: Rect, target: Rect) {
  const start = rectBorderPoint(source, rectCenter(target))
  const end = rectBorderPoint(target, rectCenter(source))
  return { sourceX: start.x, sourceY: start.y, targetX: end.x, targetY: end.y }
}

export const center = (node: InternalNode) => rectCenter(nodeRect(node))
export const borderPoint = (node: InternalNode, toward: XYPosition) => rectBorderPoint(nodeRect(node), toward)
export const borderToBorder = (source: InternalNode, target: InternalNode) =>
  rectBorderToBorder(nodeRect(source), nodeRect(target))

/** How far along segment a→b the closest point to `p` is (0 = a, 1 = b), and how far `p` is from it. */
export function projectOntoSegment(p: XYPosition, a: XYPosition, b: XYPosition): { t: number; distance: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq))
  return { t, distance: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)) }
}

/** Whether two boxes overlap or touch. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height
}

const ARROW_LENGTH = 9
const ARROW_HALF_WIDTH = 4.5

/** SVG polygon points for an arrowhead whose tip is at `to`, pointing away from `from`. */
export function arrowHead(from: XYPosition, to: XYPosition): string {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const back = { x: to.x - Math.cos(angle) * ARROW_LENGTH, y: to.y - Math.sin(angle) * ARROW_LENGTH }
  const nx = -Math.sin(angle) * ARROW_HALF_WIDTH
  const ny = Math.cos(angle) * ARROW_HALF_WIDTH
  return `${to.x},${to.y} ${back.x + nx},${back.y + ny} ${back.x - nx},${back.y - ny}`
}
