import { useState } from "react"
import { readConsent, writeConsent } from "@/lib/consent"
import styles from "./CookieConsent.module.scss"

export function CookieConsent() {
  const [visible, setVisible] = useState(() => readConsent() === null)

  if (!visible) return null

  function handleAccept() {
    writeConsent("accepted")
    setVisible(false)
  }

  function handleReject() {
    writeConsent("rejected")
    setVisible(false)
    // Reload so Supabase starts again from this origin's own storage
    window.location.reload()
  }

  return (
    <div className={styles.banner}>
      <span className={styles.text}>
        This site uses cookies for authentication across subdomains.{" "}
        <a href="/privacy" className={styles.link}>Privacy policy</a>
      </span>
      <div className={styles.actions}>
        <button className={styles.accept} onClick={handleAccept}>Accept</button>
        <button className={styles.reject} onClick={handleReject}>Reject</button>
      </div>
    </div>
  )
}
