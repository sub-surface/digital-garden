/**
 * Sets the card's type: satori, which lays out with WebAssembly. It runs here
 * and not on the page because the page's CSP (src/worker/security.ts) allows no
 * WebAssembly, and a worker answers to its own script's headers instead.
 */
import satori from "satori"

export interface CardJob {
  id: number
  tree: Parameters<typeof satori>[0]
  options: Parameters<typeof satori>[1]
}
export type CardReply = { id: number; svg: string } | { id: number; error: string }

self.onmessage = async (e: MessageEvent<CardJob>) => {
  const { id, tree, options } = e.data
  let reply: CardReply
  try {
    reply = { id, svg: await satori(tree, options) }
  } catch (err) {
    reply = { id, error: err instanceof Error ? err.message : String(err) }
  }
  self.postMessage(reply)
}
