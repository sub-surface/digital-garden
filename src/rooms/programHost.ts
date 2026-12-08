/**
 * The program host: what a room's page may ask of whatever is showing it.
 * On the garden a game is a page (not embedded); in the OS it is a window
 * that can close itself and open other programs. Hosts provide it, programs
 * read it with useProgramHost(); it lives here, in the rooms contract, so the
 * OS and the graph never import the games room to share it.
 */
import { createContext, useContext } from "react"

interface ProgramHostValue {
  embedded: boolean
  close?: () => void
  open?: (slug: string) => void
}

const ProgramHostContext = createContext<ProgramHostValue>({ embedded: false })

export const ProgramHostProvider = ProgramHostContext.Provider
export function useProgramHost() {
  return useContext(ProgramHostContext)
}
