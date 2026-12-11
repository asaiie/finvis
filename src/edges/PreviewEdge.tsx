import type { ConnectionLineComponentProps, XYPosition } from '@xyflow/react'
import { arrowHead, borderPoint, borderToBorder, center } from '../canvas/geometry'

/**
 * The line shown while drawing a new edge. It leaves the source node's border
 * toward the pointer; once the pointer is over (or near) a node it can connect
 * to, it snaps to exactly where the finished arrow will be.
 */
export function PreviewEdge({ fromNode, toNode, connectionStatus, toX, toY }: ConnectionLineComponentProps) {
  // toX/toY are in canvas coordinates. (The `pointer` prop is in screen pixels, so it's off whenever the view is panned or zoomed.)
  const pointer = { x: toX, y: toY }
  const snapped = toNode && toNode.id !== fromNode.id && connectionStatus !== 'invalid'

  let start: XYPosition
  let end: XYPosition
  if (snapped) {
    const line = borderToBorder(fromNode, toNode)
    start = { x: line.sourceX, y: line.sourceY }
    end = { x: line.targetX, y: line.targetY }
  } else {
    start = borderPoint(fromNode, pointer)
    end = pointer
  }

  // Inside the source node there is no line to draw yet.
  const c = center(fromNode)
  if (!snapped && Math.hypot(end.x - c.x, end.y - c.y) <= Math.hypot(start.x - c.x, start.y - c.y)) return null

  return (
    <g className={`preview-edge${snapped ? ' is-snapped' : ''}`}>
      <path d={`M${start.x},${start.y} L${end.x},${end.y}`} fill="none" />
      {snapped && <polygon points={arrowHead(start, end)} />}
    </g>
  )
}
