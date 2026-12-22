/**
 * Arrow keys on a pointy-top hex board, in axial coordinates. Left and right
 * follow the row. A hex has no neighbour straight above or below it, so up and
 * down lean one way and then the other, and a run of them stays in its column.
 */
export type ArrowKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown"
export const isArrow = (key: string): key is ArrowKey => /^Arrow(Left|Right|Up|Down)$/.test(key)

/** The hex an arrow leads to, or null at the edge (`has` says what's on the board). */
export function hexStep(q: number, r: number, key: ArrowKey, has: (q: number, r: number) => boolean): [number, number] | null {
  if (key === "ArrowLeft" || key === "ArrowRight") {
    const to = key === "ArrowLeft" ? q - 1 : q + 1
    return has(to, r) ? [to, r] : null
  }
  const up = key === "ArrowUp"
  const odd = (r & 1) !== 0
  const straight: [number, number] = up ? [odd ? q : q + 1, r - 1] : [odd ? q - 1 : q, r + 1]
  const other: [number, number] = up ? [odd ? q + 1 : q, r - 1] : [odd ? q : q - 1, r + 1]
  return has(...straight) ? straight : has(...other) ? other : null
}
