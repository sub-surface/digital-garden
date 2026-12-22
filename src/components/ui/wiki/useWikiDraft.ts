/**
 * A long form's unsent text, kept in this browser as it's typed and dropped
 * once it's sent. Content, not a setting, so it isn't in a store (gotcha #16):
 * one localStorage key per form, and per page for edits.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { useUnsaved } from "@/rooms/programHost"

const PAUSE_MS = 600

export function readDraft<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    const value: unknown = raw ? JSON.parse(raw) : null
    return value && typeof value === "object" ? (value as T) : null
  } catch (e) {
    console.warn(`[wiki] could not read the draft ${key}:`, e)
    return null
  }
}

/**
 * Keep `value` under `key`. `null` means there's nothing worth keeping (and
 * drops what was); `undefined` means it isn't known yet, so leave it alone.
 * `notKept` names something in the form a draft can't hold, so leaving asks.
 * Returns whether the last save failed, and a way to save this moment.
 */
export function useWikiDraft<T extends object>(key: string, value: T | null | undefined, notKept: string | null = null) {
  const [failed, setFailed] = useState(false)
  const text = value === undefined ? undefined : value === null ? null : JSON.stringify(value)
  const latest = useRef({ key, text })
  useLayoutEffect(() => { latest.current = { key, text } })

  const saveNow = useCallback((): boolean => {
    const { key: at, text: t } = latest.current
    if (t === undefined) return true
    try {
      if (t === null) localStorage.removeItem(at)
      else if (localStorage.getItem(at) !== t) localStorage.setItem(at, t)
      setFailed(false)
      return true
    } catch (e) {
      console.warn(`[wiki] could not keep the draft ${at}:`, e)
      setFailed(true)
      return false
    }
  }, [])

  useEffect(() => {
    if (text === undefined) return
    if (text === null) { saveNow(); return }
    const t = setTimeout(saveNow, PAUSE_MS)
    return () => clearTimeout(t)
  }, [key, text, saveNow])

  // Leaving inside that pause: save on the way out.
  useEffect(() => {
    window.addEventListener("pagehide", saveNow)
    return () => {
      window.removeEventListener("pagehide", saveNow)
      saveNow()
    }
  }, [key, saveNow])

  useUnsaved(!text ? null : failed ? "This browser couldn't keep a copy of what you've written. Leave and lose it?" : notKept)
  return { failed, saveNow }
}
