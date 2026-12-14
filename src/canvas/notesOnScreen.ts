import { useReactFlow } from '@xyflow/react'
import { useCallback } from 'react'
import type { Position } from '../core/document'
import { getDocument } from '../core/store'

/**
 * Where each minimized note is drawn right now, for edits that may free notes (deleting, changing a formula),
 * so a freed note stays where it was on screen instead of jumping to its last free spot.
 */
export function useNotesOnScreen(): () => Record<string, Position> {
  const { getInternalNode } = useReactFlow()
  return useCallback(() => {
    const onScreen: Record<string, Position> = {}
    for (const id of Object.keys(getDocument().notes)) {
      const internal = getInternalNode(id)
      if (internal) onScreen[id] = internal.internals.positionAbsolute
    }
    return onScreen
  }, [getInternalNode])
}
