import { useMemo } from "react"
import { useStore } from "@/store"
import { isLandableNote } from "@/hooks/useRandomNote"
import { drawerBlurb, drawerPick, drawerWhen } from "@/lib/drawer"
import { localIso } from "@/lib/iso-day"

/**
 * "In a drawer": the day's old note, under the desk's shelves (deskBlock puts
 * `<Drawer />` there). Picked by src/lib/drawer.ts from the content index;
 * the placeholder keeps its height (base.scss) so nothing jumps when it lands.
 */
export function Drawer() {
  const contentIndex = useStore((s) => s.contentIndex)
  const note = useMemo(() => {
    if (!contentIndex) return null
    return drawerPick(Object.values(contentIndex), localIso(new Date()), 0, (slug) => isLandableNote(slug, {}))
  }, [contentIndex])
  if (!note) return null
  const blurb = drawerBlurb(note)
  return (
    <p>
      <strong>In a drawer</strong> · <a href={`/${note.slug}`} className="internal-link">{note.title}</a>{" "}
      <span style={{ opacity: 0.55 }}>({drawerWhen(note)})</span>
      {blurb && <>: {blurb}</>}
    </p>
  )
}
