import { createContext, useContext } from 'react'

/** Pans to a node or note by id, selects it and flashes it. Provided by the canvas. */
export const JumpContext = createContext<(id: string) => void>(() => {})

export const useJumpTo = () => useContext(JumpContext)
