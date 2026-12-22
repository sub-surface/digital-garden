import { useState, type CSSProperties, type MouseEvent } from "react"
import { emoteSrc } from "@/lib/emoteIndex"
import styles from "./Chat.module.scss"

/** An emote, or its `:name:` when there's no such picture. Swapped by React and
 * not by replacing the node: React would later try to remove an element that
 * had gone, and take the room down with it. */
export function Emote({ name, style, onClick }: { name: string; style?: CSSProperties; onClick?: (src: string, e: MouseEvent) => void }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (failed === name) return <>{`:${name}:`}</>
  const src = emoteSrc(name)
  return (
    <img
      src={src}
      alt={`:${name}:`}
      className={styles.emote}
      style={style}
      onClick={onClick && ((e) => onClick(src, e))}
      onError={() => setFailed(name)}
    />
  )
}
