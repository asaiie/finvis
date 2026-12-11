import { BaseEdge, getStraightPath, useInternalNode, type EdgeProps } from '@xyflow/react'
import type { CSSProperties } from 'react'
import { arrowHead, borderToBorder, nodeRect, rectsOverlap } from '../canvas/geometry'
import { useRipple } from '../canvas/rippleStore'

/**
 * A straight line between the borders of two nodes, ignoring handles. Each end aims at
 * the other node's centre, so edges from different drivers reach a parent at different
 * points instead of converging on one spot.
 *
 * Three kinds, by edge type:
 * - 'formula': an arrow from a node to a formula that uses it. Selectable.
 * - 'informational': a hand-drawn arrow, lighter. Selectable and deletable.
 * - 'dotted': the faint dotted line from a minimized note to its expanded note. No arrowhead,
 *   not clickable, and hidden while the two overlap (it would only cross them).
 */
export function Edge({ id, type, source, target, style }: EdgeProps) {
  const sourceNode = useInternalNode(source)
  const targetNode = useInternalNode(target)
  const active = useRipple((s) => s.active)
  if (!sourceNode || !targetNode) return null

  const dotted = type === 'dotted'
  if (dotted && rectsOverlap(nodeRect(sourceNode), nodeRect(targetNode))) return null

  const line = borderToBorder(sourceNode, targetNode)
  const [path] = getStraightPath(line)
  if (dotted) return <BaseEdge id={id} path={path} className="dotted-edge" interactionWidth={0} />

  // The arrowhead is drawn here rather than as an SVG marker, so it takes the same colour as the
  // line when selected (markers have a fixed colour of their own).
  const head = arrowHead({ x: line.sourceX, y: line.sourceY }, { x: line.targetX, y: line.targetY })
  // While an edit ripples through the model, a glow runs along each arrow the change travels.
  const rippleStep = active?.ripple.edges[id]
  return (
    <>
      <BaseEdge id={id} path={path} style={style} className={type === 'informational' ? 'informational-edge' : undefined} />
      <polygon className={`edge-arrowhead${type === 'informational' ? ' informational-edge' : ''}`} points={head} />
      {rippleStep !== undefined && (
        <path
          key={active!.play}
          className="ripple-trail"
          d={path}
          pathLength={1}
          style={{ '--ripple-step': rippleStep } as CSSProperties}
          aria-hidden
        />
      )}
    </>
  )
}
