import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { BookOpen, Clock3, Gift, RefreshCw, Sparkles, Zap } from 'lucide-react'
import {
  coinApi,
  coinsChanged,
  type CoinEntry,
  type CoinWallet,
  type LevelVoucherReward,
  type RewardNotification,
} from './coinApi'

import './learning-wallet.css'

const number = (value: number) => value.toLocaleString()
const utcLabel = (value: string | null) => value ? `${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value))} UTC` : '—'

export function ScratchVoucherCard({ reward, onRevealed, layout = 'wallet' }: { reward: LevelVoucherReward; onRevealed: (updated: LevelVoucherReward) => void; layout?: 'wallet' | 'square' }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scratching = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const merchant = reward.merchant_name || `${reward.zone} voucher`
  const merchantKey = merchant.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  useEffect(() => {
    const node = canvas.current
    const ctx = node?.getContext('2d')
    if (!node || !ctx || !reward.can_reveal) return
    const width = node.width, height = node.height
    const gradient = ctx.createLinearGradient(0, 0, width, height)
    gradient.addColorStop(0, '#dff1ff'); gradient.addColorStop(.36, '#f4f9ff'); gradient.addColorStop(.72, '#d5eaff'); gradient.addColorStop(1, '#c6e2ff')
    ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height)
    ctx.save(); ctx.globalAlpha = .18; ctx.strokeStyle = '#5d9dcc'; ctx.lineWidth = 1
    for (let x = -height; x < width; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + height, height); ctx.stroke() }
    ctx.restore()
    const badgeWidth = Math.min(250, width - 42)
    ctx.fillStyle = '#ffffffd9'
    ctx.beginPath(); ctx.roundRect((width - badgeWidth) / 2, 25, badgeWidth, 46, 16); ctx.fill()
    ctx.fillStyle = '#1685d1'; ctx.font = '850 16px system-ui'; ctx.textAlign = 'center'; ctx.fillText('CLOUD LEARNING', width / 2, 54, badgeWidth - 20)
    ctx.fillStyle = '#193957'; ctx.font = '900 20px system-ui'; ctx.fillText('SCRATCH TO REVEAL', width / 2, height / 2 + 4, width - 28)
    ctx.fillStyle = '#526b84'; ctx.font = '600 12px system-ui'; ctx.fillText('Rub with your finger or mouse', width / 2, height / 2 + 30, width - 28)
    ctx.globalCompositeOperation = 'destination-out'
  }, [reward.id, reward.can_reveal])

  const erase = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!scratching.current || busy) return
    const node = event.currentTarget, ctx = node.getContext('2d')
    if (!ctx) return
    const bounds = node.getBoundingClientRect()
    const x = (event.clientX - bounds.left) * node.width / bounds.width
    const y = (event.clientY - bounds.top) * node.height / bounds.height
    ctx.beginPath(); ctx.arc(x, y, 19, 0, Math.PI * 2); ctx.fill()
  }
  const completeScratch = async () => {
    const node = canvas.current, ctx = node?.getContext('2d')
    if (!node || !ctx || busy) return
    const pixels = ctx.getImageData(0, 0, node.width, node.height).data
    let clear = 0, sampled = 0
    for (let i = 3; i < pixels.length; i += 4 * 12) { sampled++; if (pixels[i] < 80) clear++ }
    if (clear / Math.max(1, sampled) < .42) return
    setBusy(true); setError('')
    try { const updated = await coinApi.revealReward(reward.id); coinsChanged(); onRevealed(updated) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'The voucher could not be revealed.'); setBusy(false) }
  }

  return <article className={`level-voucher-card merchant-${merchantKey} ${layout === 'square' ? 'is-square' : ''} ${reward.expired ? 'is-expired' : ''} ${reward.revealed_at ? 'is-revealed' : ''}`}>
    {reward.outcome === 'voucher' && reward.revealed_at ? <div className="revealed-voucher-square">
      <div className="revealed-voucher-brand"><BookOpen size={17}/><span>Cloud Learning</span></div>
      {reward.expired && <span className="revealed-voucher-kicker">EXPIRED</span>}
      <strong>{merchant}</strong>
      <span className="revealed-voucher-caption">Your voucher code</span>
      <code>{reward.voucher_code}</code>
      <button type="button" disabled={!reward.voucher_code} onClick={() => { if (reward.voucher_code) void navigator.clipboard?.writeText(reward.voucher_code) }}>Copy code</button>
      {reward.voucher_instructions && <p>{reward.voucher_instructions.toLowerCase().includes('qa demo') ? 'Demo voucher · not redeemable' : reward.voucher_instructions}</p>}
      <small><Clock3 size={13}/> Expires {utcLabel(reward.expires_at)}</small>
    </div> : <>
      {layout === 'wallet' && <div className="level-voucher-top"><span className="level-voucher-icon merchant-mark" aria-hidden="true">{merchant.slice(0, 1).toUpperCase()}</span><div><strong>{merchant}</strong><small>Level {reward.level} · {reward.zone} reward</small></div><span className={`level-voucher-state ${reward.expired ? 'expired' : 'waiting'}`}>{reward.expired ? 'Expired' : 'Ready to reveal'}</span></div>}
      {reward.outcome === 'xp' ? <p className="level-reward-xp"><Sparkles size={16}/> {reward.xp_amount} XP added to your wallet</p> : reward.expired ? <p className="level-voucher-expired">This voucher expired and is disabled. It cannot be reused.</p> : <div className="scratch-voucher-wrap"><div className="scratch-voucher-underlay"><span>LEVEL {reward.level} · {reward.zone.toUpperCase()}</span><strong>•••• ••••</strong><small>Your reward is under the cover</small><small>Expires {utcLabel(reward.expires_at)}</small></div><canvas ref={canvas} width={380} height={380} aria-label="Scratch to reveal your Cloud Learning voucher" onPointerDown={event => { scratching.current = true; event.currentTarget.setPointerCapture(event.pointerId); erase(event) }} onPointerMove={erase} onPointerUp={() => { scratching.current = false; void completeScratch() }} onPointerCancel={() => { scratching.current = false }}/></div>}
      {error && <p className="adv-inline-error" role="alert">{error}</p>}{busy && <p role="status">Revealing your voucher…</p>}
      {layout === 'wallet' && <small className="level-voucher-deadline"><Clock3 size={13}/> Expires {utcLabel(reward.expires_at)}</small>}
    </>}
  </article>
}

export function CoinWalletDetails({ wallet, onRewardRevealed }: { wallet: CoinWallet; onRewardRevealed?: () => void }) {
  const available = wallet.xp?.available ?? wallet.available
  const bonus = wallet.xp?.bonus_available ?? wallet.xp?.bonus ?? available
  const earned = wallet.xp?.claimable ?? 0
  return <>
    <div className="cp-xp-balance"><span className="cp-xp-emblem"><Zap size={28} fill="currentColor" /></span><div><span>Available XP</span><strong>{number(available)} <small>XP</small></strong><p>{wallet.reserved > 0 ? `${number(wallet.reserved)} XP reserved for challenges` : 'Available for quizzes and duels'}</p></div></div>
    <div className="cp-xp-sources"><div><span>Starter XP</span><strong>{number(bonus)} XP</strong><small>For quizzes and duels</small></div><div><span>Earned XP available</span><strong>{number(earned)} XP</strong><small>From learning and quiz rewards</small></div></div>
    {!!wallet.level_rewards?.length && <div className="cp-wallet-gifts"><h3><Gift size={18}/> Level rewards</h3><p className="level-rewards-intro">Scratch an active voucher to reveal its code. Revealed codes stay here until their app expiry.</p>{wallet.level_rewards.map(reward => <ScratchVoucherCard key={reward.id} reward={reward} onRevealed={() => onRewardRevealed?.()}/>)}</div>}
  </>
}

export default function LearningWallet({
  online,
  refreshKey = 0,
}: {
  online: boolean
  refreshKey?: number
}) {
  const [wallet, setWallet] = useState<CoinWallet | null>(null)
  const [rewardNotifications, setRewardNotifications] = useState<RewardNotification[]>([])
  const [loading, setLoading] = useState(true),
    [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false),
    [entries, setEntries] = useState<CoinEntry[]>([]),
    [historyError, setHistoryError] = useState('')
  const [historyLoading, setHistoryLoading] = useState(false),
    [offset, setOffset] = useState(0),
    [nextOffset, setNextOffset] = useState<number | null>(null)
  useEffect(() => {
    const update = () => setRevision((value) => value + 1)
    window.addEventListener('cloudpath:coins-changed', update)
    window.addEventListener('focus', update)
    return () => {
      window.removeEventListener('cloudpath:coins-changed', update)
      window.removeEventListener('focus', update)
    }
  }, [])
  useEffect(() => {
    if (!online) {
      setLoading(false)
      return
    }
    let live = true
    setLoading(true)
    coinApi
      .wallet()
      .then((value) => {
        if (live) {
          setWallet(value)
          setError('')
        }
      })
      .catch((reason) => {
        if (live)
          setError(
            reason instanceof Error
              ? reason.message
              : 'Your wallet could not be loaded.',
          )
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [online, revision, refreshKey])
  useEffect(() => {
    if (!online) return
    let live = true
    coinApi.rewardNotifications().then(result => {
      if (live) setRewardNotifications(result.items.filter(item => !item.read_at))
    }).catch(() => { if (live) setRewardNotifications([]) })
    return () => { live = false }
  }, [online, revision, refreshKey])
  useEffect(() => {
    if (!online || !historyOpen) return
    let live = true
    setHistoryLoading(true)
    setHistoryError('')
    coinApi
      .transactions(offset)
      .then((value) => {
        if (live) {
          setEntries(value.items)
          setNextOffset(value.next_offset)
        }
      })
      .catch(() => {
        if (live) setHistoryError('Wallet history could not be loaded.')
      })
      .finally(() => {
        if (live) setHistoryLoading(false)
      })
    return () => {
      live = false
    }
  }, [online, historyOpen, offset, revision])
  return (
    <section
      className="coin-panel cp-learning-wallet"
    >
      {!!rewardNotifications.length && <div className="level-reward-notices" aria-label="Reward notifications">
        {rewardNotifications.map(item => <article key={item.id}><div><b>{item.title}</b><p>{item.message}</p></div><button type="button" onClick={async () => { await coinApi.readRewardNotification(item.id); setRewardNotifications(rows => rows.filter(row => row.id !== item.id)); coinsChanged() }}>Got it</button></article>)}
      </div>}
      <div className="coin-panel-heading">
        <h2>
          <Zap size={22} /> XP wallet
        </h2>
        <button
          type="button"
          className="button subtle-button"
          disabled={!online || loading}
          onClick={() => setRevision((value) => value + 1)}
        >
          <RefreshCw size={15} />
          Refresh wallet
        </button>
      </div>
      {!online && (
        <p role="status">
          Reconnect to refresh your XP balance and rewards.
        </p>
      )}
      {loading && !wallet && <p role="status">Loading your wallet…</p>}
      {error && (
        <p className="adv-inline-error" role="alert">
          {error}
        </p>
      )}
      {wallet && (
        <>
          <CoinWalletDetails wallet={wallet} onRewardRevealed={() => setRevision(value => value + 1)} />
          <button
            type="button"
            className="button subtle-button"
            onClick={() => setHistoryOpen((value) => !value)}
          >
            {historyOpen ? 'Hide wallet history' : 'View wallet history'}
          </button>
          {historyOpen && (
            <div className="coin-history">
              {historyLoading ? (
                <p role="status">Loading history…</p>
              ) : historyError ? (
                <p role="alert">{historyError}</p>
              ) : (
                <>
                  <div className="coin-table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Activity</th>
                          <th>XP change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entries.map((entry) => (
                          <tr key={entry.id}>
                            <td>
                              {new Date(entry.created_at).toLocaleString()}
                            </td>
                            <td>
                              {entry.kind === 'coin_conversion_retired'
                                  ? 'Previous balance converted to XP'
                                  : entry.kind === 'login_bonus'
                                  ? 'Previous login bonus'
                                  : entry.kind === 'signup_bonus'
                                    ? 'Signup bonus · once per account'
                                    : entry.kind === 'starter_adjustment'
                                      ? 'Extra login bonus corrected'
                                      : entry.kind === 'starter_receipt'
                                        ? 'One-time signup bonus recorded'
                                        : entry.kind === 'fresh_start'
                                          ? 'Starter XP'
                                          : entry.kind === 'topic_xp'
                                            ? 'Topic mastered'
                                            : entry.kind.replace(/_/g, ' ')}
                            </td>
                            <td>
                              {entry.balance_delta > 0 ? '+' : ''}
                              {entry.balance_delta} XP
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!entries.length && <p>No wallet transactions yet.</p>}
                  <div className="cp-wallet-paging">
                    <button
                      type="button"
                      className="button subtle-button"
                      disabled={!offset}
                      onClick={() =>
                        setOffset((value) => Math.max(0, value - 20))
                      }
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="button subtle-button"
                      disabled={nextOffset === null}
                      onClick={() =>
                        nextOffset !== null && setOffset(nextOffset)
                      }
                    >
                      Next
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
