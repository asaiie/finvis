import { useInternalNode, ViewportPortal } from '@xyflow/react'
import type { CSSProperties } from 'react'
import { formatChange } from '../core/numbers'
import type { RippleNode } from '../core/ripple'
import { useRipple } from './rippleStore'

/**
 * While an edit ripples through the model: a chip at each changed node's top-right corner saying how
 * much its value went up (green) or down (red).
 *
 * Drawn in React Flow's viewport portal rather than inside the node, so it sits above everything,
 * corner notes included: it's only there for a moment. (Inside the node, it couldn't rise above the
 * notes, which are drawn in a higher layer.)
 */
export function RippleChips() {
  const active = useRipple((s) => s.active)
  if (!active) return null
  return (
    <ViewportPortal>
      {Object.entries(active.ripple.nodes).map(
        ([id, mark]) => mark.change && <RippleChip key={`${active.play}-${id}`} nodeId={id} mark={mark as Required<RippleNode>} />,
      )}
    </ViewportPortal>
  )
}

function RippleChip({ nodeId, mark }: { nodeId: string; mark: Required<RippleNode> }) {
  // Follows the node live, so the chip stays put on it even if the node is dragged mid-ripple.
  const node = useInternalNode(nodeId)
  if (!node) return null
  const { x, y } = node.internals.positionAbsolute
  const anchor: CSSProperties = { left: x + (node.measured.width ?? 0), top: y }
  return (
    <span className="change-chip-anchor" style={anchor} aria-hidden>
      <span className={`change-chip ${mark.change.by > 0 ? 'is-up' : 'is-down'}`} style={{ '--ripple-step': mark.step } as CSSProperties}>
        {formatChange(mark.change.by, mark.change.unit)}
      </span>
    </span>
  )
}
