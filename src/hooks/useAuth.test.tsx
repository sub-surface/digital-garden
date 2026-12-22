import { render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const authMocks = vi.hoisted(() => ({
  getSession: vi.fn(async () => ({ data: { session: null } })),
  onAuthStateChange: vi.fn(() => ({
    data: { subscription: { unsubscribe: vi.fn() } },
  })),
}))

const client = vi.hoisted(() => ({
  auth: {
    setSession: vi.fn(),
    signInWithOtp: vi.fn(),
    signInWithPassword: vi.fn(async () => ({ error: null })),
    signUp: vi.fn(),
    resetPasswordForEmail: vi.fn(),
    updateUser: vi.fn(),
    signOut: vi.fn(),
  },
}))
const lazy = vi.hoisted(() => ({ hint: true, loads: 0 }))

vi.mock("@/lib/supabase", () => ({
  authConfigured: true,
  authHint: () => lazy.hint,
  loadSupabase: vi.fn(async () => {
    lazy.loads++
    return { auth: { ...client.auth, ...authMocks } }
  }),
  whenSupabase: () => () => {},
}))

import { AuthProvider, useAuth } from "./useAuth"

function AuthProbe() {
  const auth = useAuth()
  return <span>{auth.loading ? "loading" : "ready"}</span>
}

describe("AuthProvider", () => {
  beforeEach(() => {
    vi.stubEnv("VITE_DEV_AUTH_EMAIL", "")
    vi.stubEnv("VITE_DEV_AUTH_PASSWORD", "")
  })

  afterEach(() => vi.unstubAllEnvs())

  it("shares one session subscription and bootstrap across all consumers", async () => {
    const view = render(
      <AuthProvider>
        <AuthProbe />
        <AuthProbe />
      </AuthProvider>,
    )

    expect(await screen.findAllByText("ready")).toHaveLength(2)
    expect(authMocks.onAuthStateChange).toHaveBeenCalledTimes(1)
    expect(authMocks.getSession).toHaveBeenCalledTimes(1)

    const subscription = authMocks.onAuthStateChange.mock.results[0].value.data.subscription
    view.unmount()
    await waitFor(() => expect(subscription.unsubscribe).toHaveBeenCalledTimes(1))
  })

  it("doesn't download auth for an anonymous garden reader", async () => {
    lazy.hint = false
    lazy.loads = 0
    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    )
    expect(await screen.findByText("ready")).toBeTruthy()
    expect(lazy.loads).toBe(0)
    lazy.hint = true
  })

  it("says whose account a sign-in link is for, and signs in only on a yes", async () => {
    const getUser = vi.fn(async () => ({ data: { user: { id: "someone", email: "stranger@example.test" } }, error: null }))
    Object.assign(client.auth, { getUser })
    const setSession = client.auth.setSession.mockResolvedValue({ data: { session: null }, error: null })
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false)
    const open = () => {
      window.location.hash = "#access_token=a&refresh_token=r"
      return render(<AuthProvider><AuthProbe /></AuthProvider>)
    }
    const first = open()
    await waitFor(() => expect(ask).toHaveBeenCalledWith(expect.stringContaining("stranger@example.test")))
    expect(window.location.hash).toBe("")
    expect(setSession).not.toHaveBeenCalled()
    first.unmount()

    vi.spyOn(console, "error").mockImplementation(() => undefined) // the pretend exchange gives no session
    ask.mockReturnValue(true)
    open()
    await waitFor(() => expect(setSession).toHaveBeenCalledWith({ access_token: "a", refresh_token: "r" }))
  })
})
