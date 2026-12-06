import { useId, type ReactNode } from 'react'
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion'
import { Swords, Users } from 'lucide-react'
import './quiz-challenges.css'

type ChallengeScreen = 'challenges' | 'active-users'

export default function ChallengesSection({ screen, onNavigate, children }: {
  screen: ChallengeScreen
  onNavigate: (screen: ChallengeScreen) => void
  children: ReactNode
}) {
  const navigationId = useId()
  const reducedMotion = useReducedMotion()
  return <section className="challenges-section" aria-label="Challenges">
    <header className="challenges-header">
      <h1>Challenges</h1>
    <LayoutGroup id={navigationId}><nav className="challenges-navigation" aria-label="Challenge navigation">
      <button type="button" className="challenge-mode-option" data-mode="quiz" aria-current={screen === 'challenges' ? 'page' : undefined} onClick={() => onNavigate('challenges')}>
        {screen === 'challenges' && <motion.span className="challenges-tab-indicator" layoutId="active-challenge-tab" transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 36 }}/>}
        <span className="challenge-mode-icon" aria-hidden="true"><Swords size={21}/></span>
        <span className="challenge-mode-copy"><b>Quiz Challenges</b><small>Answer first · then invite</small></span>
      </button>
      <button type="button" className="challenge-mode-option" data-mode="live" aria-current={screen === 'active-users' ? 'page' : undefined} onClick={() => onNavigate('active-users')}>
        {screen === 'active-users' && <motion.span className="challenges-tab-indicator" layoutId="active-challenge-tab" transition={reducedMotion ? { duration: 0 } : { type: 'spring', stiffness: 420, damping: 36 }}/>}
        <span className="challenge-mode-icon" aria-hidden="true"><Users size={21}/></span>
        <span className="challenge-mode-copy"><b>Active Users<span className="challenge-mode-live-dot" aria-label="Live"/></b><small>Play live</small></span>
      </button>
    </nav></LayoutGroup>
    </header>
    <motion.div key={screen} className="challenges-content" initial={reducedMotion ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reducedMotion ? 0 : .2 }}>
      {children}
    </motion.div>
  </section>
}
