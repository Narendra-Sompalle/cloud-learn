import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Check, Gift, Zap } from 'lucide-react'
import type { LevelVoucherReward } from './coinApi'
import { ScratchVoucherCard } from './LearningWallet'
import './section-reward.css'

export type SectionReward = {
  pathId: string
  topicTitle: string
  xp: number
  levelReward?: LevelVoucherReward | null
  nextTopicId: string | null
  courseComplete: boolean
}

export function earnedSectionReward(passed: unknown, xp: unknown): number {
  return passed === true && typeof xp === 'number' && Number.isSafeInteger(xp) && xp > 0 ? xp : 0
}

export default function SectionRewardCelebration({ reward, onContinue, onReview }: {
  reward: SectionReward; onContinue: () => void; onReview: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [levelReward, setLevelReward] = useState(reward.levelReward ?? null)
  const [step, setStep] = useState<'xp' | 'voucher'>('xp')
  const hasVoucher = levelReward?.outcome === 'voucher'
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const element = dialog.current
    const root = document.documentElement
    const body = document.body
    const previousRootOverflow = root.style.overflow
    const previousBodyOverflow = body.style.overflow
    root.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    element?.showModal()
    element?.focus()
    return () => { element?.close(); root.style.overflow = previousRootOverflow; body.style.overflow = previousBodyOverflow; previous?.focus() }
  }, [])
  return <dialog ref={dialog} tabIndex={-1} className={`section-reward-dialog${step === 'voucher' ? ' has-voucher-step' : ''}`} aria-labelledby="section-reward-title" aria-describedby="section-reward-description"
    onCancel={event => { event.preventDefault(); onReview() }}>
    {step === 'xp' && <div className="section-reward-confetti" aria-hidden="true">{Array.from({ length: 18 }, (_, index) => <span key={index} style={{ '--piece': index } as CSSProperties}/>)}</div>}
    <div className="section-reward-content">
      <header className="reward-brandbar">
        <span className="reward-brandmark"><BookOpen size={18}/></span>
        <strong>Cloud Learning</strong>
        <span className="reward-brand-caption">REWARDS</span>
      </header>
      {hasVoucher && step === 'xp' && <div className="reward-steps" aria-label="Step 1 of 2: XP earned">
        <span className="is-current"><b>01</b> XP earned</span>
        <i aria-hidden="true"/>
        <span><b>02</b> Voucher</span>
      </div>}
      {step === 'xp' ? <section className="reward-simple reward-simple-xp">
        <div className="reward-success-icon" aria-hidden="true"><Check size={27} strokeWidth={3}/></div>
        <span className="reward-simple-label">{reward.courseComplete ? 'COURSE COMPLETE' : 'SECTION COMPLETE'}</span>
        <h1 id="section-reward-title">{reward.courseComplete ? 'You did it!' : 'Nice work!'}</h1>
        <p id="section-reward-description"><strong>{reward.topicTitle}</strong> {reward.courseComplete ? 'is complete.' : 'is complete. Keep it going.'}</p>
        <div className="reward-xp-card"><div className="reward-xp-symbol"><Zap size={31}/></div><div className="reward-xp-copy"><span>Added to your XP balance</span><strong id="section-reward-amount">+{reward.xp} <small>XP</small></strong></div></div>
        {hasVoucher && <div className="reward-voucher-unlocked"><span className="reward-voucher-icon"><Gift size={19}/></span><span><strong>Your level-up voucher is ready</strong><small>Level {levelReward?.level} · {levelReward?.zone}</small></span><span className="reward-ready-dot" aria-label="Ready"/> </div>}
        <button data-reward-continue className="button primary section-reward-continue" onClick={() => hasVoucher ? setStep('voucher') : onContinue()}>{hasVoucher ? 'Continue to voucher' : reward.courseComplete ? 'Continue to certificate' : reward.nextTopicId ? 'Continue to next lesson' : 'Continue learning'}<ArrowRight size={17}/></button>
        {!reward.courseComplete && <button className="text-link section-reward-review" onClick={onReview}>Review quiz results</button>}
      </section> : <section className="reward-simple reward-simple-voucher">
        <button className="reward-back-button" type="button" onClick={() => setStep('xp')}><ArrowLeft size={15}/> XP reward</button>
        <span className="reward-simple-label">LEVEL-UP SURPRISE</span>
        <h1 id="section-reward-title">Your voucher is ready</h1>
        <p id="section-reward-description">Scratch the card to reveal your code.</p>
        <span className="reward-level-badge">LEVEL {levelReward?.level} <i/> {levelReward?.zone.toUpperCase()}</span>
        {levelReward && <ScratchVoucherCard reward={levelReward} layout="square" onRevealed={setLevelReward}/>}
        <p className="reward-profile-note">You can also save it and reveal it later in your profile.</p>
        <button data-reward-continue className="button primary section-reward-continue" onClick={onContinue}>{levelReward?.can_reveal ? 'Keep in Profile & continue' : reward.courseComplete ? 'Continue to certificate' : reward.nextTopicId ? 'Continue to next lesson' : 'Continue learning'}<ArrowRight size={17}/></button>
      </section>}
    </div>
  </dialog>
}
