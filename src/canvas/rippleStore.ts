/**
 * The ripple playing on the canvas right now, if any. UI state only: never saved, never undone.
 *
 * Kept in its own small store, rather than in the canvas's UI state, so only the nodes and arrows that
 * ripple re-render, and the document's node objects can still be passed to React Flow untouched.
 */
import { create } from 'zustand'
import type { Ripple } from '../core/ripple'

/** One tick of the ripple, in milliseconds. CSS uses the same value (--ripple-tick). */
export const RIPPLE_TICK = 180
/** How long after its tick a node's pulse and change chip last. */
const RIPPLE_TAIL = 2000

/** `play` counts up with each ripple, so a new edit mid-ripple restarts the animations (used as a React key). */
export type ActiveRipple = { play: number; ripple: Ripple }

export const useRipple = create<{ active?: ActiveRipple }>(() => ({}))

let plays = 0
let clearTimer: ReturnType<typeof setTimeout> | undefined

export function playRipple(ripple: Ripple): void {
  clearTimeout(clearTimer)
  useRipple.setState({ active: { play: ++plays, ripple } })
  clearTimer = setTimeout(() => useRipple.setState({ active: undefined }), ripple.lastStep * RIPPLE_TICK + RIPPLE_TAIL)
}
