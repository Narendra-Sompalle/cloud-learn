import { useId, type ReactNode } from 'react'
import RoadCharacter from './RoadCharacter'
import RoadControls from './RoadControls'
import RoadEnvironment from './RoadEnvironment'
import { useCartoon } from './CartoonState'
import { SCENIC_PRESETS } from './cartoonEngine'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Zap,
  Gift,
  LockKeyhole,
  Sparkles,
} from 'lucide-react'
import type { Certification, LearnerProgress } from '../types'
import { topicStatus } from '../service'
import { topicIsUnlocked } from '../topicAccess'
import { coinApi, coinsChanged } from '../coinApi'
import { AdventureDialog, Confetti, Nimbus, Progress, SpringButton } from './ui'

type Reward = {
  topic_id: string
  after_topics: number
  eligible: boolean
  claimed: boolean
  xp: number
}

export default function AdventurePath({
  path,
  progress,
  onTopic,
  intro,
}: {
  path: Certification
  progress: LearnerProgress
  onTopic: (id: string) => void
  intro?: ReactNode
}) {
  const cartoon = useCartoon()
  const theme = cartoon.themes[path.id]
  const scene =
    SCENIC_PRESETS[theme?.preset ?? 'alpine'] ?? SCENIC_PRESETS.alpine
  const landscapeRef = useRef<HTMLElement>(null)
  const [landscape, setLandscape] = useState({ height: 900, inset: 0, width: 0 })
  const mapRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const roadRef = useRef<SVGPathElement>(null)
  const gradientId = useId().replace(/:/g, '')
  const [touring, setTouring] = useState(false)
  const finishTour = useCallback(() => setTouring(false), [])
  const [rewards, setRewards] = useState<Reward[]>([])
  const [rewardOpen, setRewardOpen] = useState<Reward | null>(null)
  const [claim, setClaim] = useState<{
    amount: number
    already: boolean
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const currentNode = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const mastered = path.topics.filter(
    (topic) => topicStatus(progress, path.id, topic.id) === 'Mastered',
  ).length
  useEffect(() => {
    let active = true
    setTouring(false)
    setRewards([])
    setRewardOpen(null)
    setClaim(null)
    setError('')
    void coinApi
      .adventureRewards(path.id)
      .then((value) => {
        if (active) setRewards(value.checkpoints)
      })
      .catch(() => {
        /* Lessons remain accessible if rewards cannot load. */
      })
    return () => {
      active = false
    }
  }, [path.id, mastered])
  const nodes = useMemo(() => {
    const items: {
      id: string
      type: 'topic' | 'chest'
      index: number
      topicIndex: number
    }[] = []
    path.topics.forEach((topic, i) => {
      items.push({
        id: topic.id,
        type: 'topic',
        index: items.length,
        topicIndex: i,
      })
      if ((i + 1) % 3 === 0)
        items.push({
          id: `reward-${topic.id}`,
          type: 'chest',
          index: items.length,
          topicIndex: i,
        })
    })
    return items
  }, [path])
  const spacing = 168
  const mapHeight = Math.max(320, (nodes.length - 1) * spacing + 168)
  const positions = [320, 430, 320, 210, 320, 430, 320, 210]
  const points = nodes.map((node, i) => ({
    x: positions[i % positions.length],
    y: 68 + i * spacing,
    ...node,
  }))
  useEffect(() => {
    const root = landscapeRef.current
    const map = mapRef.current
    if (!root || !map) return
    const measure = () => {
      const height = Math.ceil(root.getBoundingClientRect().height)
      const inset = Math.round(map.getBoundingClientRect().top - root.getBoundingClientRect().top)
      const width = root.clientWidth
      setLandscape(previous => previous.height === height && previous.inset === inset && previous.width === width ? previous : { height, inset, width })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    return () => observer.disconnect()
  }, [path.id])
  const curve =
    points
      .map((point, i) =>
        i === 0
          ? `M ${point.x} ${landscape.width > 700 ? -landscape.inset : 0} L ${point.x} ${point.y}`
          : `C ${points[i - 1].x} ${point.y - spacing / 2}, ${point.x} ${point.y - spacing / 2}, ${point.x} ${point.y}`,
      )
      .join(' ') +
    (points.length ? ` L ${points[points.length - 1].x} ${mapHeight}` : '')
  const active = path.topics.findIndex(
    (topic) => topicStatus(progress, path.id, topic.id) !== 'Mastered',
  )
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const node = currentNode.current
      if (!node) return
      const bounds = node.getBoundingClientRect()
      const headerBottom =
        document
          .querySelector<HTMLElement>('.adv-header')
          ?.getBoundingClientRect().bottom ?? 0
      if (
        bounds.top < headerBottom + 12 ||
        bounds.bottom > window.innerHeight - 96
      )
        node.scrollIntoView({ block: 'center', behavior: 'instant' })
    })
    return () => cancelAnimationFrame(frame)
  }, [path.id])
  const claimReward = async () => {
    if (!rewardOpen || busy) return
    setBusy(true)
    setError('')
    try {
      const result = await coinApi.claimAdventureReward(
        path.id,
        rewardOpen.topic_id,
      )
      setClaim({
        amount: result.xp_awarded,
        already: result.already_claimed,
      })
      setRewards((rows) =>
        rows.map((row) =>
          row.topic_id === rewardOpen.topic_id
            ? { ...row, claimed: true }
            : row,
        ),
      )
      coinsChanged()
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : 'Could not open this reward. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section
      ref={landscapeRef}
      className={`adv-course-journey cp-course-landscape${scene.isNight ? ' is-night' : ''}`}
      style={{ background: theme?.background ? `url(${theme.background}) center/cover` : scene.skyBg }}
      aria-labelledby={`${gradientId}-title`}
    >
      {!theme?.background && <RoadEnvironment height={landscape.height} scene={scene} />}
      {intro && <div className="cp-course-intro">{intro}</div>}
      <h2 className="sr-only" id={`${gradientId}-title`}>
        Your course journey
      </h2>
      <p className="sr-only">
        Pass each topic quiz to unlock the next stop. Revisit completed topics
        anytime.
      </p>
      <div className="adv-journey-tools">
        <RoadControls pathId={path.id} touring={touring} onTour={() => setTouring(value => !value)} />
        <span className="adv-path-count" aria-label={`${mastered} of ${path.topics.length} topics mastered`}>
          <Check size={15} /><b>{mastered}/{path.topics.length}</b><span>topics mastered</span>
        </span>
      </div>
      <div className="adv-journey-status">
        <div className="adv-map-legend">
          <span>
            <i className="done" />
            Completed
          </span>
          <span>
            <i className="active" />
            Up next
          </span>
          <span>
            <LockKeyhole size={11} />
            Not unlocked yet
          </span>
        </div>
      </div>
      <div className="cp-road-surface">
        <div
          ref={mapRef}
          className={`adv-map cp-cinematic-road ${scene.isNight ? 'is-night' : ''}`}
          style={{
            height: mapHeight,
            background: 'transparent',
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 640 ${mapHeight}`}
            preserveAspectRatio="none"
            className="adv-map-curve"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
                <stop stopColor={scene.isNight ? '#28353d' : '#56616a'} />
                <stop
                  offset=".5"
                  stopColor={scene.isNight ? '#18272f' : '#3e4850'}
                />
                <stop
                  offset="1"
                  stopColor={scene.isNight ? '#24343c' : '#515b62'}
                />
              </linearGradient>
              <pattern
                id={`${gradientId}-grain`}
                width="64"
                height="64"
                patternUnits="userSpaceOnUse"
              >
                {/* Static aggregate keeps the asphalt texture inexpensive while scrolling. */}
                <path
                  d="M4 7h.1m13 6h.1m22-9h.1m17 16h.1M9 34h.1m18-7h.1m16 14h.1m17-9h.1M5 58h.1m19-9h.1m17 10h.1m15-7h.1"
                  stroke="#fff"
                  strokeWidth="1"
                  strokeLinecap="round"
                  opacity=".13"
                />
                <path
                  d="M11 4h.1m22 13h.1m18-8h.1M3 24h.1m16 18h.1m19-8h.1m21 12h.1M14 61h.1m20-9h.1m14 11h.1"
                  stroke="#14212a"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  opacity=".16"
                />
              </pattern>
            </defs>
            <path
              d={curve}
              fill="none"
              stroke="#243b30"
              strokeWidth="80"
              opacity=".12"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={curve}
              fill="none"
              stroke={scene.isNight ? '#64716b' : '#c5c3b4'}
              strokeWidth="70"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={curve}
              fill="none"
              stroke="#eeeede"
              strokeWidth="62"
              vectorEffect="non-scaling-stroke"
            />
            <path
              ref={roadRef}
              d={curve}
              fill="none"
              stroke={`url(#${gradientId})`}
              strokeWidth="58"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={curve}
              fill="none"
              stroke={`url(#${gradientId}-grain)`}
              strokeWidth="57"
              vectorEffect="non-scaling-stroke"
            />
            <path
              d={curve}
              fill="none"
              stroke={scene.isNight ? '#d2c79b' : '#f3df9e'}
              strokeWidth="2"
              strokeDasharray="10 12"
              vectorEffect="non-scaling-stroke"
              opacity=".92"
            />
          </svg>
          {points.length > 0 && (
            <RoadCharacter
              key={`${path.id}:${landscape.width > 700 ? landscape.inset : 0}`}
              stage={mapRef}
              svg={svgRef}
              road={roadRef}
              targetY={
                (
                  points.find(
                    (point) =>
                      point.type === 'topic' &&
                      point.topicIndex ===
                        (active < 0 ? path.topics.length - 1 : active),
                  ) ?? points[points.length - 1]
                )?.y ?? 95
              }
              night={scene.isNight}
              touring={touring}
              firstY={points[0].y}
              lastY={points[points.length - 1].y}
              onTourEnd={finishTour}
            />
          )}
          <span
            className="adv-map-decoration decoration-one"
            aria-hidden="true"
          >
            ✦
          </span>
          <span
            className="adv-map-decoration decoration-two"
            aria-hidden="true"
          >
            ✧
          </span>
          {points.map((point) => {
            const topic = path.topics[point.topicIndex]
            if (point.type === 'chest') {
              const reward = rewards.find((row) => row.topic_id === topic.id)
              const unlocked = !!reward?.eligible || !!reward?.claimed
              return (
                <div
                  key={point.id}
                  className={`adv-map-node adv-chest-node ${!unlocked ? 'is-locked' : ''} ${point.x >= 320 ? 'has-label-left' : 'has-label-right'}`}
                  style={{ left: `${point.x / 6.4}%`, top: point.y }}
                >
                  <motion.div
                    animate={
                      unlocked && !reward?.claimed && !reduced
                        ? { rotate: [0, -7, 7, -4, 0] }
                        : undefined
                    }
                    transition={{
                      duration: 0.7,
                      repeat: Infinity,
                      repeatDelay: 5,
                    }}
                  >
                    <SpringButton
                      className={`adv-chest ${unlocked ? 'unlocked' : ''}`}
                      disabled={!reward || !unlocked}
                      aria-label={
                        reward?.claimed
                          ? 'View opened bonus chest'
                          : unlocked
                            ? `Open bonus chest: ${reward?.xp} XP`
                            : 'Bonus chest: pass the previous three topic quizzes to unlock'
                      }
                      onClick={() => {
                        if (reward) {
                          setRewardOpen(reward)
                          setClaim(null)
                          setError('')
                        }
                      }}
                    >
                      <Gift size={22} strokeWidth={1.8} />
                      {reward?.claimed ? (
                        <Check size={13} className="adv-chest-check" />
                      ) : (
                        <Sparkles size={13} className="adv-chest-spark" />
                      )}
                    </SpringButton>
                  </motion.div>
                  <div className="cp-stop-info">
                    <span className="cp-stop-number">BONUS STOP</span>
                    <b>
                      {reward?.claimed
                        ? 'Treasure collected'
                        : 'A little extra motivation'}
                    </b>
                    <small>
                      {reward ? `+${reward.xp} bonus XP` : 'Bonus chest'}
                    </small>
                    {!unlocked && (
                      <small>
                        Pass the first {point.topicIndex + 1} topic quizzes to
                        open
                      </small>
                    )}
                  </div>
                </div>
              )
            }
            const done = topicStatus(progress, path.id, topic.id) === 'Mastered'
            const current = !done && point.topicIndex === active
            const unlocked = topicIsUnlocked(path, topic.id, progress)
            return (
              <div
                key={point.id}
                ref={current ? currentNode : undefined}
                className={`adv-map-node ${point.x >= 320 ? 'has-label-left' : 'has-label-right'} ${done ? 'is-done' : current ? 'is-current' : unlocked ? 'is-review' : 'is-locked'}`}
                style={{ left: `${point.x / 6.4}%`, top: point.y }}
              >
                <SpringButton
                  className="adv-skill-node"
                  disabled={!unlocked}
                  onClick={() => onTopic(topic.id)}
                  aria-label={`${topic.title}: ${done ? 'completed, review lesson' : current ? 'start lesson' : unlocked ? 'review lesson' : 'locked, pass earlier topic quizzes'}`}
                >
                  {done ? <Check size={20} /> : unlocked ? <span>{String(point.topicIndex + 1).padStart(2, '0')}</span> : <LockKeyhole size={17} />}
                </SpringButton>
                <div className="cp-stop-info">
                  <span className="cp-stop-number">
                    STOP {String(point.topicIndex + 1).padStart(2, '0')}
                  </span>
                  <b>{topic.title}</b>
                  <small>
                    {done
                      ? 'Mastered · 100 XP'
                      : current
                        ? `${topic.duration} · +100 mastery XP`
                        : unlocked
                          ? 'Open lesson · Explore again'
                          : `Pass ${path.topics[point.topicIndex - 1]?.title ?? 'the previous topic'} to unlock`}
                  </small>
                  {unlocked && (
                    <SpringButton
                      className="adv-node-start"
                      aria-label={`${done ? 'Review' : 'Open'} ${topic.title}`}
                      onClick={() => onTopic(topic.id)}
                    >
                      {done ? 'Review topic' : 'Open topic'} <ChevronRight size={13} />
                    </SpringButton>
                  )}
                </div>
              </div>
            )
          })}
          {!points.length && (
            <div className="adv-map-empty">
              <Nimbus />
              <p>This track’s lessons are on their way.</p>
            </div>
          )}
        </div>
      </div>
      {rewardOpen && (
        <AdventureDialog
          title="Adventure bonus chest"
          onClose={() => {
            if (!busy) setRewardOpen(null)
          }}
          className="adv-reward-dialog"
        >
          <Confetti show={!!claim && !claim.already} />
          <div className="adv-reward-illustration">
            <Gift size={64} />
            <Sparkles size={25} />
          </div>
          <span className="adv-kicker">A WELL-EARNED LITTLE EXTRA</span>
          <h2>
            {claim || rewardOpen.claimed
              ? 'Treasure unlocked!'
              : rewardOpen.eligible
                ? 'You’ve earned this.'
                : 'A reward worth learning for.'}
          </h2>
          <p>
            {claim?.already || rewardOpen.claimed
              ? 'You already collected this chest. Keep exploring for the next one.'
              : claim
                ? 'Your bonus XP have been added to your wallet.'
                : rewardOpen.eligible
                  ? 'Three lessons mastered. Open your chest and celebrate your progress.'
                  : `Pass the first ${rewardOpen.after_topics} topic quizzes in this track to unlock this chest.`}
          </p>
          <div className="adv-reward-amount">
            <Zap size={25} />
            {claim ? `+${claim.amount}` : `+${rewardOpen.xp}`}
            <small>XP</small>
          </div>
          {error && (
            <p className="feature-error" role="alert">
              {error}
            </p>
          )}
          <SpringButton
            className="adv-primary"
            disabled={busy}
            onClick={
              claim || rewardOpen.claimed || !rewardOpen.eligible
                ? () => setRewardOpen(null)
                : () => void claimReward()
            }
          >
            {busy
              ? 'Opening…'
              : claim || rewardOpen.claimed
                ? 'Keep exploring'
                : rewardOpen.eligible
                  ? 'Open my chest'
                  : 'Back to the adventure'}
            <ArrowRight size={17} />
          </SpringButton>
        </AdventureDialog>
      )}
      <Progress
        value={(mastered / Math.max(1, path.topics.length)) * 100}
        label={`${path.name} completion`}
        className="adv-map-bottom-progress"
      />
    </section>
  )
}
