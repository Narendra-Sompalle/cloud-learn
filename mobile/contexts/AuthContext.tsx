import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import { ApiError, getSession, signIn, signOut, signUp, subscribeToAuthExpiry, type AccountUser } from '@/services/api'

type AuthContextValue = {
  user: AccountUser | null
  ready: boolean
  sessionError: string
  signInWithPassword: (email: string, password: string) => Promise<void>
  signUpWithPassword: (email: string, password: string, displayName: string, acceptedTerms: boolean) => Promise<void>
  signOutCurrentUser: () => Promise<void>
  refreshSession: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AccountUser | null>(null)
  const [ready, setReady] = useState(false)
  const [sessionError, setSessionError] = useState('')
  const generation = useRef(0)
  const authMutation = useRef(false)

  const refreshSession = useCallback(async () => {
    if (authMutation.current) return
    const version = ++generation.current
    try {
      const current = await getSession()
      if (version !== generation.current) return
      setUser(current)
      setSessionError('')
    } catch (error) {
      if (version !== generation.current) return
      if (error instanceof ApiError && error.status === 401) {
        setUser(null)
        setSessionError('')
      } else {
        setSessionError(error instanceof Error ? error.message : 'Could not verify your Cloudpath session.')
      }
    } finally {
      if (version === generation.current) setReady(true)
    }
  }, [])

  const verifySignedInUser = useCallback(async (expected: AccountUser, version: number) => {
    let current: AccountUser
    try { current = await getSession() }
    catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        throw new ApiError('Your credentials were accepted, but the session cookie was not retained. Restart the Expo server and reload this preview. On a phone, check the API HTTPS address or emulator port forwarding.', 401)
      }
      throw error
    }
    if (!current?.id || current.id !== expected.id || current.learner_id !== expected.learner_id) {
      throw new ApiError('The server accepted sign-in, but this device could not verify the same account session. Check the API HTTPS address and try again.')
    }
    if (version !== generation.current) throw new ApiError('Your account session changed during sign-in. Please try again.')
    setUser(current)
    setReady(true)
    setSessionError('')
  }, [])

  useEffect(() => {
    void refreshSession()
    const unsubscribe = subscribeToAuthExpiry(() => {
      if (authMutation.current) return
      generation.current++
      setUser(null)
      setSessionError('')
      setReady(true)
    })
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refreshSession() })
    return () => { generation.current++; subscription.remove(); unsubscribe() }
  }, [refreshSession])

  const authenticate = useCallback(async (operation: () => Promise<AccountUser>) => {
    if (authMutation.current) throw new ApiError('An account request is already in progress.')
    authMutation.current = true
    const version = ++generation.current
    try { await verifySignedInUser(await operation(), version) }
    finally { authMutation.current = false }
  }, [verifySignedInUser])

  const value = useMemo<AuthContextValue>(() => ({
    user,
    ready,
    sessionError,
    refreshSession,
    signInWithPassword: async (email, password) => authenticate(() => signIn(email.trim(), password)),
    signUpWithPassword: async (email, password, displayName, acceptedTerms) => authenticate(() => signUp(email.trim(), password, displayName.trim(), acceptedTerms)),
    signOutCurrentUser: async () => {
      if (authMutation.current) throw new ApiError('An account request is already in progress.')
      authMutation.current = true
      generation.current++
      try {
        try { await signOut() }
        catch (error) { if (!(error instanceof ApiError && error.status === 401)) throw error }
        setUser(null)
        setSessionError('')
      } finally { authMutation.current = false }
    },
  }), [user, ready, sessionError, refreshSession, authenticate])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}
