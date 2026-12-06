import { useId, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  Award,
  BookOpen,
  BrainCircuit,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Flame,
 
  GraduationCap,
  LayoutGrid,
  LockKeyhole,
  Target,
  Wallet,
  WifiOff,
  Zap,
} from 'lucide-react'
import type {
  Certification,
  CourseCertificate,
  LearnerProgress,
} from '../types'
import type { AiUsageSummary } from '../api'
import { topicStatus } from '../service'
import { useAdventure } from './AdventureState'
import { Nimbus, Panel, Progress, SpringButton } from './ui'

const profileTabs = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'achievements', label: 'Achievements', icon: Award },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
  { id: 'study', label: 'Study tools', icon: BookOpen },
] as const
type ProfileTab = (typeof profileTabs)[number]['id']

export default function AdventureProfile({
  aiUsage,
  identity,
  catalog,
  progress,
  certificates,
  overall,
  offlineLessonCount,
  onOffline,
  onPath,
  onExplore,
  onCertificate,
  walletContent,
  planningContent,
  externalContent,
}: {
  aiUsage: AiUsageSummary | null
  identity: ReactNode
  catalog: Certification[]
  progress: LearnerProgress
  certificates: CourseCertificate[]
  overall: number
  offlineLessonCount: number
  onOffline: () => void
  onPath: (id: string) => void
  onExplore: () => void
  onCertificate: (certificate: CourseCertificate) => void
  walletContent: ReactNode
  planningContent: ReactNode
  externalContent: ReactNode
}) {
  const [tab, setTab] = useState<ProfileTab>('overview')
  const id = useId()
  const tabs = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const { earnedXp: xp, streak, wallet } = useAdventure()
  const earned = certificates.filter((item) => item.status !== 'revoked')
  const completed = new Set(earned.map((item) => item.pathId))
  const active = catalog.filter(
    (course) =>
      !completed.has(course.id) &&
      (course.id === progress.activePathId ||
        progress.attempts.some((attempt) => attempt.pathId === course.id) ||
        course.topics.some(
          (topic) =>
            topicStatus(progress, course.id, topic.id) !== 'Not started',
        )),
  )
  const mastered = Object.values(progress.topicStatus).filter(
    (value) => value === 'Mastered',
  ).length
  const courseProgress = (course: Certification) =>
    Math.round(
      (course.topics.filter(
        (topic) => topicStatus(progress, course.id, topic.id) === 'Mastered',
      ).length /
        Math.max(1, course.topics.length)) *
        100,
    )
  const levelProgress = (xp % 500) / 5
  const milestones = [
    {
      title: 'First steps',
      detail: 'Master your first lesson',
      done: mastered > 0,
      icon: BookOpen,
      tone: 'sky',
    },
    {
      title: 'On a roll',
      detail: 'Build a 3-day study streak',
      done: streak >= 3,
      icon: Flame,
      tone: 'amber',
    },
    {
      title: 'Cloud graduate',
      detail: 'Earn a course certificate',
      done: earned.length > 0,
      icon: GraduationCap,
      tone: 'emerald',
    },
    {
      title: 'Level explorer',
      detail: 'Reach 500 XP earned',
      done: xp >= 500,
      icon: Zap,
      tone: 'violet',
    },
  ]
  const openTab = (next: ProfileTab) => setTab(next)
  const certificateShelf = (limit?: number) => (
    <div className="adv-certificate-shelf">
      {earned.slice(0, limit).map((certificate) => (
        <SpringButton
          className="adv-certificate-tile"
          key={certificate.id}
          onClick={() => onCertificate(certificate)}
          aria-label={`View ${certificate.courseName} certificate`}
        >
          <span className="adv-certificate-preview" aria-hidden="true">
            <span className="adv-certificate-mini-brand">
              Cloud Learning
            </span>
            <span className="adv-certificate-mini-title">
              CERTIFICATE OF ACHIEVEMENT
            </span>
            <Award size={37} />
            <i />
            <span className="adv-certificate-seal">
              <Check size={12} />
            </span>
          </span>
          <span className="adv-certificate-details">
            <small>{certificate.provider}</small>
            <b>{certificate.courseName}</b>
            <span>
              {certificate.validityStatus}
              <ArrowRight size={14} />
            </span>
          </span>
        </SpringButton>
      ))}
    </div>
  )
  return (
    <div className="adv-profile-page">
      {identity}
      <div className="adv-profile-metrics">
        {[
          {
            label: 'XP earned',
            value: xp.toLocaleString(),
            detail: `Level ${Math.floor(xp / 500) + 1} explorer`,
            icon: Zap,
            tone: 'violet',
          },
          {
            label: 'Study streak',
            value: streak,
            detail: streak === 1 ? 'Day of momentum' : 'Days of momentum',
            icon: Flame,
            tone: 'amber',
          },
          {
            label: 'Lessons mastered',
            value: mastered,
            detail: 'Knowledge that stays with you',
            icon: CheckCircle2,
            tone: 'emerald',
          },
          {
            label: 'Certificates',
            value: earned.length,
            detail: 'Proof of your progress',
            icon: Award,
            tone: 'sky',
          },
        ].map(({ label, value, detail, icon: Icon, tone }) => (
          <Panel key={label} className={`adv-profile-metric tone-${tone}`}>
            <span>
              <Icon size={20} />
            </span>
            <div>
              <small>{label}</small>
              <b>{value}</b>
              <p>{detail}</p>
            </div>
          </Panel>
        ))}
      </div>
      <div
        className="adv-profile-tabs"
        ref={tabs}
        role="tablist"
        aria-label="Profile sections"
      >
        {profileTabs.map(({ id: key, label, icon: Icon }, index) => (
          <SpringButton
            key={key}
            id={`${id}-${key}`}
            role="tab"
            aria-selected={tab === key}
            aria-controls={`${id}-panel`}
            tabIndex={tab === key ? 0 : -1}
            className={tab === key ? 'is-active' : ''}
            onClick={() => openTab(key)}
            onKeyDown={(event) => {
              if (
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
              )
                return
              event.preventDefault()
              const next =
                event.key === 'Home'
                  ? 0
                  : event.key === 'End'
                    ? profileTabs.length - 1
                    : (index +
                        (event.key === 'ArrowRight' ? 1 : -1) +
                        profileTabs.length) %
                      profileTabs.length
              openTab(profileTabs[next].id)
              tabs.current
                ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
                [next]?.focus()
            }}
          >
            <Icon size={16} />
            {label}
            {tab === key && (
              <motion.i
                className="adv-profile-tab-line"
                layoutId={`${id}-indicator`}
              />
            )}
          </SpringButton>
        ))}
      </div>
      <div
        id={`${id}-panel`}
        role="tabpanel"
        aria-labelledby={`${id}-${tab}`}
        tabIndex={0}
        className="adv-profile-tabpanel"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            {tab === 'overview' && (
              <div className="adv-profile-columns">
                <div className="adv-profile-primary">
                  <Panel className="adv-profile-learning">
                    <div className="adv-profile-section-head">
                      <div>
                        <span className="adv-kicker">YOUR NEXT SMALL WIN</span>
                        <h2>Keep your curiosity going.</h2>
                      </div>
                      <SpringButton
                        className="adv-text-button"
                        onClick={onExplore}
                      >
                        All tracks <ArrowRight size={14} />
                      </SpringButton>
                    </div>
                    {active.length ? (
                      <div className="adv-profile-track-list">
                        {active.slice(0, 4).map((course) => (
                          <SpringButton
                            key={course.id}
                            className="adv-profile-track"
                            onClick={() => onPath(course.id)}
                          >
                            <span
                              className={`adv-course-emblem ${/azure|microsoft/i.test(course.provider) ? 'sky' : /aws|amazon/i.test(course.provider) ? 'amber' : 'emerald'}`}
                            >
                              <BookOpen size={23} />
                            </span>
                            <span className="adv-profile-track-copy">
                              <small>
                                {course.provider} · {course.level}
                              </small>
                              <b>{course.name}</b>
                              <span>
                                <Progress
                                  value={courseProgress(course)}
                                  label={`${course.name} mastery`}
                                />
                                <strong>{courseProgress(course)}%</strong>
                              </span>
                            </span>
                            <ChevronRight size={18} />
                          </SpringButton>
                        ))}
                      </div>
                    ) : (
                      <div className="adv-profile-empty">
                        <Nimbus size={90} />
                        <b>Your next chapter is waiting.</b>
                        <p>
                          Choose a track and start building your cloud
                          confidence.
                        </p>
                        <SpringButton
                          className="adv-primary"
                          onClick={onExplore}
                        >
                          Explore learning tracks <ArrowRight size={15} />
                        </SpringButton>
                      </div>
                    )}
                  </Panel>
                  <Panel>
                    <div className="adv-profile-section-head">
                      <div>
                        <span className="adv-kicker">
                          YOUR MILESTONES
                        </span>
                        <h2>Progress worth celebrating</h2>
                      </div>
                      <SpringButton
                        className="adv-text-button"
                        onClick={() => openTab('achievements')}
                      >
                        View all <ArrowRight size={14} />
                      </SpringButton>
                    </div>
                    <div className="adv-badge-grid">
                      {milestones.map(
                        ({ title, detail, done, icon: Icon, tone }) => (
                          <div
                            key={title}
                            className={`adv-achievement-badge tone-${tone} ${done ? 'is-earned' : 'is-upcoming'}`}
                          >
                            <span>
                              <Icon size={27} />
                              {done ? (
                                <Check size={10} />
                              ) : (
                                <LockKeyhole size={10} />
                              )}
                            </span>
                            <b>{title}</b>
                            <small>{detail}</small>
                            <em>{done ? 'Unlocked' : 'Up next'}</em>
                          </div>
                        ),
                      )}
                    </div>
                    <div className="adv-profile-certificate-preview">
                      <div className="adv-profile-section-head">
                        <div>
                          <span className="adv-kicker">CERTIFICATES</span>
                          <h3>Made it. Earned it.</h3>
                        </div>
                        <span className="adv-count-pill">{earned.length} earned</span>
                      </div>
                      {earned.length ? (
                        certificateShelf(2)
                      ) : (
                        <div className="adv-certificate-empty">
                          <Award size={28} />
                          <div>
                            <b>Your first certificate has a place here.</b>
                            <p>Complete a learning track to earn it.</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </Panel>
                </div>
                <aside className="adv-profile-secondary">
                  <Panel className="adv-profile-ai-usage">
                    <div className="adv-profile-section-head">
                      <h3>Daily AI study help</h3>
                      <BrainCircuit size={19} />
                    </div>
                    {aiUsage ? (
                      <>
                        <b>{aiUsage.included_tokens_used.toLocaleString()} <small>of {aiUsage.included_token_limit.toLocaleString()} reading tokens used today</small></b>
                        <Progress value={aiUsage.included_usage_percent} label="Daily reading token usage" />
                        {!aiUsage.ai_enabled && <p>{aiUsage.block_reason === 'AI_TOKEN_LIMIT_REACHED' ? 'Daily reading limit reached.' : 'AI study help is currently unavailable.'}</p>}
                      </>
                    ) : <p>Checking today’s AI token usage…</p>}
                  </Panel>
                  <Panel className="adv-profile-level">
                    <span className="adv-level-medallion">
                      <Zap size={33} fill="currentColor" />
                    </span>
                    <span className="adv-kicker">EVERY STEP ADDS UP</span>
                    <h2>Level {Math.floor(xp / 500) + 1} explorer</h2>
                    <p>{500 - (xp % 500)} XP until your next level.</p>
                    <Progress
                      value={levelProgress}
                      label="Explorer level progress"
                    />
                    <div>
                      <span>{xp.toLocaleString()} XP</span>
                      <span>{(Math.floor(xp / 500) + 1) * 500} XP</span>
                    </div>
                  </Panel>
                  <Panel className="adv-profile-wallet-preview">
                    <div className="adv-profile-section-head">
                      <h3>A little treasure</h3>
                      <Zap className="cp-xp-icon" size={18} />
                    </div>
                    <b>
                      {wallet ? wallet.available.toLocaleString() : '—'}
                      <small>available XP</small>
                    </b>
                    <p>Earn XP through lessons, bonus chests, and duels. Track your progress and level here.</p>
                    <SpringButton
                      className="adv-text-button"
                      onClick={() => openTab('wallet')}
                    >
                      Open your wallet <ArrowRight size={14} />
                    </SpringButton>
                  </Panel>
                  <Panel className="adv-profile-activity-card">
                    <div className="adv-profile-section-head">
                      <div>
                        <span className="adv-kicker">YOUR LEARNING JOURNEY</span>
                        <h2>Your recent steps</h2>
                      </div>
                      <Clock3 size={18} />
                    </div>
                    {progress.activity.length ? (
                      <ol className="adv-profile-activity">
                        {progress.activity.slice(0, 4).map((item, index) => (
                          <li key={`${item.date}-${index}`}>
                            <i />
                            <div><b>{item.label}</b><small>{item.date}</small></div>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p className="adv-profile-muted">Your learning activity will appear as you explore.</p>
                    )}
                    <div className="adv-profile-library-inline">
                      <span><WifiOff size={17}/><b>Your pocket library</b></span>
                      <small>{offlineLessonCount} saved {offlineLessonCount === 1 ? 'lesson' : 'lessons'} on this device</small>
                      <SpringButton className="adv-text-button" onClick={onOffline}>Open saved lessons <ArrowRight size={14}/></SpringButton>
                    </div>
                  </Panel>
                </aside>
              </div>
            )}
            {tab === 'achievements' && (
              <div className="adv-profile-stack">
                <Panel>
                  <div className="adv-profile-section-head">
                    <div>
                      <span className="adv-kicker">
                        THE RESULTS OF SHOWING UP
                      </span>
                      <h2>Your certificate collection</h2>
                    </div>
                    <span className="adv-count-pill">
                      {earned.length} earned
                    </span>
                  </div>
                  {earned.length ? (
                    certificateShelf()
                  ) : (
                    <div className="adv-profile-empty">
                      <Award size={42} />
                      <h3>Your collection starts with one step.</h3>
                      <p>
                        Keep learning to earn your first course certificate.
                      </p>
                      <SpringButton className="adv-primary" onClick={onExplore}>
                        Find your next track <ArrowRight size={15} />
                      </SpringButton>
                    </div>
                  )}
                </Panel>
                {completed.size > 0 && (
                  <Panel>
                    <div className="adv-profile-section-head">
                      <h2>Completed courses</h2>
                      <CheckCircle2 size={21} />
                    </div>
                    <div className="adv-completed-tracks">
                      {catalog
                        .filter((course) => completed.has(course.id))
                        .map((course) => (
                          <div key={course.id}>
                            <span>
                              <CheckCircle2 size={20} />
                            </span>
                            <div>
                              <b>{course.name}</b>
                              <small>{course.provider} · Completed</small>
                            </div>
                            <SpringButton
                              className="adv-secondary"
                              onClick={() => onPath(course.id)}
                            >
                              Read course again <ArrowRight size={14} />
                            </SpringButton>
                          </div>
                        ))}
                    </div>
                  </Panel>
                )}
                <details className="adv-external-credentials">
                  <summary>
                    <span>
                      <Award size={18} />
                      External certifications
                    </span>
                    <ChevronRight size={16} />
                  </summary>
                  <div>{externalContent}</div>
                </details>
              </div>
            )}
            {tab === 'wallet' && (
              <div className="adv-profile-stack">
                <div className="adv-profile-section-head">
                  <div>
                    <span className="adv-kicker">READY FOR WHAT'S NEXT</span>
                    <h2>Your XP wallet</h2>
                    <p>
                      Review the rewards you’ve earned while studying.
                    </p>
                  </div>
                </div>
                <div className="adv-profile-finances">
                  {walletContent}
                </div>
              </div>
            )}
            {tab === 'study' && (
              <div className="adv-profile-stack">
                <Panel className="adv-study-summary">
                  <span>
                    <Target size={25} />
                  </span>
                  <div>
                    <span className="adv-kicker">
                      A LITTLE INTENTION GOES A LONG WAY
                    </span>
                    <h2>Make room for your next breakthrough.</h2>
                    <p>
                      {overall}% overall mastery · Set a study goal that fits
                      your life.
                    </p>
                  </div>
                </Panel>
                {planningContent}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}
