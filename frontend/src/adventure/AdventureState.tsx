import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import { coinApi, type CoinWallet } from '../coinApi'

type State = {
  xp: number
  earnedXp: number
  wallet: CoinWallet | null
  walletError: string
  streak: number
}
const Context = createContext<State | null>(null)

export function AdventureProvider({
  children,
  online,
  streak,
}: {
  children: ReactNode
  online: boolean
  streak: number
}) {
  const [wallet, setWallet] = useState<CoinWallet | null>(null)
  const [walletError, setWalletError] = useState('')
  useEffect(() => {
    if (!online) return
    let active = true,
      pending = false,
      refreshQueued = false
    const refresh = async () => {
      if (!active) return
      if (pending) {
        // A reward can arrive while the periodic wallet request is in flight.
        // Queue another read so that request cannot leave the header stale.
        refreshQueued = true
        return
      }
      pending = true
      try {
        const data = await coinApi.wallet()
        if (active) {
          setWallet(data)
          setWalletError('')
        }
      } catch {
        if (active) setWalletError('Coin balance could not be refreshed.')
      } finally {
        pending = false
        if (active && refreshQueued) {
          refreshQueued = false
          void refresh()
        }
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('cloudpath:coins-changed', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('cloudpath:coins-changed', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [online])
  const xp = wallet?.xp?.available ?? wallet?.available ?? 0
  const earnedXp = wallet?.xp?.earned ?? wallet?.earned ?? 0
  return (
    <Context.Provider
      value={{ xp, earnedXp, wallet, walletError, streak }}
    >
      {children}
    </Context.Provider>
  )
}

export function useAdventure() {
  const value = useContext(Context)
  if (!value) throw new Error('Adventure components require AdventureProvider')
  return value
}
