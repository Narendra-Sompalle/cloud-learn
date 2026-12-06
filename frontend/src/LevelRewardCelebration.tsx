import { useEffect, useRef, useState } from 'react'
import { Award, Sparkles, X } from 'lucide-react'
import { coinApi, type LevelVoucherReward } from './coinApi'
import './level-reward-celebration.css'

type Celebration = { reward: LevelVoucherReward; zoneUp: boolean }
const zoneLevels = new Set([8, 15, 21, 30, 50])

export default function LevelRewardCelebration({ learnerId, online }: { learnerId: string; online: boolean }) {
  const known = useRef<Set<string> | null>(null)
  const refreshing = useRef(false)
  const refreshPending = useRef(false)
  const [queue, setQueue] = useState<Celebration[]>([])

  useEffect(() => {
    known.current = null
    setQueue([])
    if (!learnerId || !online) return
    let live = true
    let primed = false
    const refresh = async () => {
      if (refreshing.current) {
        refreshPending.current = true
        return
      }
      refreshing.current = true
      try {
        const wallet = await coinApi.wallet()
        if (!live) return
        const rows = wallet.level_rewards ?? []
        setQueue(current => current.map(item => {
          const refreshed = rows.find(row => row.id === item.reward.id)
          return refreshed ? { ...item, reward: refreshed } : item
        }))
        if (primed && known.current) {
          const fresh = rows.filter(row => !known.current?.has(row.id)).sort((a, b) => a.level - b.level)
          if (fresh.length) setQueue(current => [...current, ...fresh.map(reward => ({ reward, zoneUp: zoneLevels.has(reward.level) }))])
        }
        known.current = new Set(rows.map(row => row.id))
        primed = true
      } catch { /* Wallet refreshes from the profile or the next XP event can retry. */ }
      finally {
        refreshing.current = false
        if (live && refreshPending.current) {
          refreshPending.current = false
          void refresh()
        }
      }
    }
    const onCoinsChanged = () => { void refresh() }
    // Listen before priming the baseline so an XP award during the first wallet
    // request is queued for a second refresh instead of being missed.
    window.addEventListener('cloudpath:coins-changed', onCoinsChanged)
    void refresh()
    window.addEventListener('focus', onCoinsChanged)
    return () => {
      live = false
      window.removeEventListener('cloudpath:coins-changed', onCoinsChanged)
      window.removeEventListener('focus', onCoinsChanged)
    }
  }, [learnerId, online])

  const current = queue[0]
  if (!current) return null
  return <aside className={`level-reward-celebration ${current.zoneUp ? 'is-zone' : ''}`} role="status" aria-live="polite">
    <span className="level-reward-celebration-icon">{current.zoneUp ? <Award size={25}/> : <Sparkles size={23}/>}</span>
    <div><small>{current.zoneUp ? 'NEW LEARNING ZONE' : 'LEVEL UP'}</small><strong>{current.zoneUp ? `Welcome to ${current.reward.zone}!` : `Level ${current.reward.level} reached!`}</strong><span>{current.reward.outcome === 'voucher' ? current.reward.revealed_at ? 'Your voucher code is saved in your wallet.' : 'Your voucher is ready to scratch in your wallet.' : `${current.reward.xp_amount} bonus XP was added to your wallet.`}</span></div>
    <button type="button" onClick={() => setQueue(items => items.slice(1))} aria-label="Dismiss reward celebration"><X size={17}/></button>
  </aside>
}
