/**
 * The program host: what a room's page may ask of whatever is showing it.
 * On the garden a game is a page (not embedded); in the OS it is a window
 * that can close itself and open other programs. Hosts provide it, programs
 * read it with useProgramHost(); it lives here, in the rooms contract, so the
 * OS and the graph never import the games room to share it.
 */
import { createContext, useContext, useEffect } from "react"

interface ProgramHostValue {
  embedded: boolean
  close?: () => void
  open?: (slug: string) => void
  /** Say what closing would lose; the host asks before it does. Null: nothing. */
  setUnsaved?: (warning: string | null) => void
}

const ProgramHostContext = createContext<ProgramHostValue>({ embedded: false })

export const ProgramHostProvider = ProgramHostContext.Provider
export function useProgramHost() {
  return useContext(ProgramHostContext)
}

/**
 * While `warning` is set, leaving takes a yes: closing the window the page is
 * in, or closing or reloading the tab.
 */
export function useUnsaved(warning: string | null) {
  const { setUnsaved } = useProgramHost()
  useEffect(() => {
    if (!warning) return
    setUnsaved?.(warning)
    const leaving = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", leaving)
    return () => {
      setUnsaved?.(null)
      window.removeEventListener("beforeunload", leaving)
    }
  }, [warning, setUnsaved])
}
