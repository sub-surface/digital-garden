import { VIDEO_FRAME_HOSTS } from "../lib/videoEmbed"

export function addSecurityHeaders(headers: Headers) {
  // CSP: allow own origin (fonts are self-hosted), Turnstile, Supabase, external images
  headers.set("Content-Security-Policy", [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    // wss: — Supabase Realtime connects over WebSocket; https: alone blocks it
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://challenges.cloudflare.com",
    // Turnstile + the video players videoEmbed.ts emits (VIDEO_FRAME_HOSTS)
    `frame-src https://challenges.cloudflare.com ${VIDEO_FRAME_HOSTS.join(" ")}`,
    "media-src 'self' blob: https:",
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
    // Should any markup ever be injected, its forms can't post elsewhere and it
    // can't re-point the page's relative URLs.
    "form-action 'self'",
    "base-uri 'self'",
  ].join("; "))
  headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
  headers.set("Cross-Origin-Opener-Policy", "same-origin")
  headers.set("X-Frame-Options", "DENY")
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin")
}
