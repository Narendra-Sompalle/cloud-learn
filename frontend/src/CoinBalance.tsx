import { useEffect, useRef, useState } from 'react'
import { Zap, X } from 'lucide-react'
import { coinApi, type CoinWallet } from './coinApi'
import { CoinWalletPanel } from './Coins'

export function CoinBalanceButton({ wallet, online, loading, error, onOpen }: { wallet: CoinWallet | null; online: boolean; loading: boolean; error: string; onOpen: () => void }) {
  const available = wallet ? new Intl.NumberFormat().format(wallet.available) : '—'
  return <button className="coin-balance-button" type="button" onClick={onOpen}
    aria-label={`XP: ${available} available${!online ? ', last known balance, offline' : ''}. Open wallet`}
    title={error || (!online ? 'Offline · last known balance' : wallet ? `${wallet.reserved} reserved · ${wallet.earned} earned · ${wallet.level.name}` : 'Open your XP wallet')}>
    <Zap size={19}/><b>{loading && !wallet ? '…' : available}</b><span className="coin-balance-label">XP</span>{!online && <small>offline</small>}
  </button>
}

export default function CoinBalance({ online }: { online: boolean }) {
  const [wallet, setWallet] = useState<CoinWallet | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!online) { setLoading(false); return }
    let live = true, pending = false
    const update = async () => {
      if (pending) return
      pending = true
      try { const value = await coinApi.wallet(); if (live) { setWallet(value); setError('') } }
      catch (reason) { if (live) setError(reason instanceof Error ? reason.message : 'XP balance unavailable') }
      finally { pending = false; if (live) setLoading(false) }
    }
    void update()
    const timer = window.setInterval(() => { void update() }, 30000)
    window.addEventListener('cloudpath:coins-changed', update); window.addEventListener('focus', update)
    return () => { live = false; window.clearInterval(timer); window.removeEventListener('cloudpath:coins-changed', update); window.removeEventListener('focus', update) }
  }, [online])
  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    dialogRef.current?.querySelector<HTMLElement>('button')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.coin-modal')) return
      if (event.key === 'Escape') setOpen(false)
      if (event.key === 'Tab') {
        const controls = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),summary,a[href]')
        if (!controls?.length) return
        const first = controls[0], last = controls[controls.length - 1]
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); previous?.focus() }
  }, [open])
  return <><CoinBalanceButton wallet={wallet} online={online} loading={loading} error={error} onOpen={() => setOpen(true)}/>
    {open && <div className="coin-wallet-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false) }}><section className="coin-wallet-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-label="Your XP wallet"><button className="icon-button coin-wallet-close" aria-label="Close XP wallet" onClick={() => setOpen(false)}><X size={19}/></button><CoinWalletPanel online={online}/></section></div>}
  </>
}
