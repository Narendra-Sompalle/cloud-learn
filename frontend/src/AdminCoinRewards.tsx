import { useEffect, useState, type FormEvent } from 'react'
import { Archive, Gift, History, RefreshCw, Save, Ticket } from 'lucide-react'
import { coinApi, type AdminLevelReward, type AdminVoucher } from './coinApi'
import './coins.css'

type Tab = 'inventory' | 'history'
const fmt = (value: string | null) => value ? `${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(new Date(value))} UTC` : '—'

export default function AdminCoinRewards() {
  const [tab, setTab] = useState<Tab>('inventory')
  const [filter, setFilter] = useState('available')
  const [vouchers, setVouchers] = useState<AdminVoucher[]>([])
  const [history, setHistory] = useState<AdminLevelReward[]>([])
  const [defaultDays, setDefaultDays] = useState(10)
  const [form, setForm] = useState({ merchant_name: '', code: '', expiry_days: '' })
  const [expiryDrafts, setExpiryDrafts] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let live = true
    setLoading(true); setError('')
    Promise.all([coinApi.rewardSettings(), coinApi.adminVouchers(filter), coinApi.adminLevelRewards()])
      .then(([settings, stock, rewards]) => {
        if (!live) return
        setDefaultDays(settings.default_expiry_days)
        setVouchers(stock.items); setHistory(rewards.items)
        setExpiryDrafts(Object.fromEntries(rewards.items.filter(row => row.expires_at && !row.expired).map(row => [row.id, String(Math.max(1, Math.ceil((new Date(row.expires_at!).getTime() - Date.now()) / 86_400_000)))])))
      }).catch(reason => { if (live) setError(reason instanceof Error ? reason.message : 'Voucher inventory could not be loaded.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [filter, reload])

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true); setError(''); setMessage('')
    try { await action(); setMessage(success); setReload(value => value + 1) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'The reward update failed.') }
    finally { setBusy(false) }
  }

  const add = async (event: FormEvent) => {
    event.preventDefault()
    await run(() => coinApi.addVoucher({ merchant_name: form.merchant_name, code: form.code, ...(form.expiry_days ? { expiry_days: Number(form.expiry_days) } : {}) }), 'Voucher added to the available pool.')
    setForm(value => ({ ...value, merchant_name: '', code: '' }))
  }

  return <section className="admin-panel coin-admin">
    <div className="coin-admin-heading"><div><span className="admin-eyebrow">REWARDS · LEVEL MILESTONES</span><h2>Voucher rewards</h2><p>Manage voucher stock and track the rewards learners receive as they level up.</p></div><button className="coin-admin-refresh" type="button" disabled={busy || loading} onClick={() => setReload(value => value + 1)}><RefreshCw size={15}/> Refresh data</button></div>
    <div className="coin-admin-tabs" role="tablist" aria-label="Reward administration">
      <button type="button" role="tab" aria-selected={tab === 'inventory'} className={tab === 'inventory' ? 'active' : ''} onClick={() => setTab('inventory')}><Ticket size={16}/> Inventory</button>
      <button type="button" role="tab" aria-selected={tab === 'history'} className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}><History size={16}/> Reward history</button>
    </div>
    {error && <p role="alert" className="admin-error">{error}</p>}{message && <p role="status" className="admin-success">{message}</p>}
    {tab === 'inventory' ? <>
      <div className="reward-expiry-default"><div className="reward-expiry-copy"><span className="reward-section-kicker">DEFAULT SETTING</span><b>Voucher expiry</b><small>Applied to new vouchers unless you set a duration below. Minimum: 1 day.</small></div><label><span>Days</span><input aria-label="Default expiry days" type="number" min={1} value={defaultDays} disabled={busy} onChange={event => setDefaultDays(Math.max(1, Number(event.target.value) || 1))}/></label><button type="button" disabled={busy} onClick={() => void run(() => coinApi.updateRewardSettings(defaultDays), 'Default expiry updated. Existing assignments are unchanged.')}><Save size={15}/> Save default</button></div>
      <form className="reward-voucher-form" onSubmit={event => void add(event)}>
        <div className="reward-form-heading"><div><span className="reward-section-kicker">VOUCHER INVENTORY</span><h3><span className="reward-form-icon"><Ticket size={17}/></span>Add a voucher code</h3><p>Available codes are assigned at new level-ups from Bronze onward (level 8, 3,500 earned XP). Section completion XP is awarded separately.</p></div></div>
        <div className="reward-voucher-fields"><label>Merchant name<input required maxLength={120} value={form.merchant_name} placeholder="For example, Swiggy" disabled={busy} onChange={event => setForm(value => ({ ...value, merchant_name: event.target.value }))}/></label><label>Voucher code<input required maxLength={500} autoComplete="off" value={form.code} placeholder="Enter the unique code" disabled={busy} onChange={event => setForm(value => ({ ...value, code: event.target.value }))}/></label><label>Expiry duration (days)<input type="number" min={1} placeholder={`Default: ${defaultDays} days`} value={form.expiry_days} disabled={busy} onChange={event => setForm(value => ({ ...value, expiry_days: event.target.value }))}/></label><button className="admin-primary reward-add-button" disabled={busy} type="submit">{busy ? 'Adding…' : 'Add voucher'}</button></div>
        <small className="reward-inventory-note"><Archive size={14}/> Leave expiry blank to use the {defaultDays}-day default. Each code must be unique and cannot be reused after assignment or expiry.</small>
      </form>
      <div className="coin-paging reward-filter"><label>Show<select value={filter} disabled={busy} onChange={event => setFilter(event.target.value)}><option value="available">Available</option><option value="assigned">Assigned</option><option value="retired">Retired</option><option value="all">All statuses</option></select></label><span>{vouchers.length} vouchers</span></div>
      {loading ? <p role="status">Loading voucher inventory…</p> : !vouchers.length ? <div className="reward-empty"><Gift size={22}/><b>No vouchers in this view</b><span>Add voucher stock to reward upcoming level-ups.</span></div> : <div className="coin-table-wrap"><table><thead><tr><th>Merchant</th><th>Code</th><th>Expiry</th><th>Status</th><th>Assigned</th><th>Action</th></tr></thead><tbody>{vouchers.map(row => <tr key={row.id}><td>{row.merchant_name}</td><td><code>{row.code}</code></td><td>{row.expiry_days} days</td><td><span className={`reward-status is-${row.status}`}>{row.status}</span></td><td>{fmt(row.assigned_at)}</td><td>{row.status === 'available' ? <button type="button" disabled={busy} onClick={() => void run(() => coinApi.retireVoucher(row.id), 'Voucher retired from available stock.') }><Archive size={14}/> Retire</button> : '—'}</td></tr>)}</tbody></table></div>}
    </> : <>
      <p className="reward-history-note">Issued vouchers and XP fallbacks are permanent records. Admin actions are audited.</p>
      {loading ? <p role="status">Loading reward history…</p> : !history.length ? <div className="reward-empty"><History size={22}/><b>No level rewards yet</b><span>New rewards will appear here as learners level up.</span></div> : <div className="coin-table-wrap"><table><thead><tr><th>Learner</th><th>Level / zone</th><th>Reward</th><th>Status</th><th>Expiry (UTC)</th><th>Admin action</th></tr></thead><tbody>{history.map(row => <tr key={row.id}><td>{row.display_name}</td><td>Level {row.level} · {row.zone}</td><td>{row.outcome === 'xp' ? `${row.xp_amount} XP` : <>{row.merchant_name}<br/><code>{row.voucher_code}</code></>}</td><td>{row.outcome === 'xp' ? 'Granted' : row.expired ? 'Expired · retired' : row.revealed_at ? 'Revealed · retired' : 'Assigned'}</td><td>{fmt(row.expires_at)}</td><td>{row.outcome === 'voucher' && !row.expired ? <div className="reward-admin-actions"><label><span className="sr-only">New expiry days</span><input aria-label={`Expiry days for level ${row.level} voucher`} type="number" min={1} value={expiryDrafts[row.id] ?? '10'} onChange={event => setExpiryDrafts(value => ({ ...value, [row.id]: event.target.value }))}/></label><button type="button" disabled={busy} onClick={() => void run(() => coinApi.changeRewardExpiry(row.id, Number(expiryDrafts[row.id] || 10)), 'Expiry changed and learner notified.')}>Update expiry</button><button type="button" disabled={busy} onClick={() => { if (window.confirm('Retire this code and assign a replacement voucher or 100 XP?')) void run(() => coinApi.replaceReward(row.id), 'Reward replaced and recorded in history.') }}>Replace / revoke</button></div> : '—'}</td></tr>)}</tbody></table></div>}
    </>}
  </section>
}
