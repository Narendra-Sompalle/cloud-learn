import PageIntro from './adventure/PageIntro'
import LearnerAvatar from './LearnerAvatar'
import { useEffect, useState } from 'react'
import { Zap, RefreshCw, Trophy } from 'lucide-react'
import { coinApi, coinsChanged, type Leader, type LeaderboardPeriod, type LeaderboardResult } from './coinApi'
import { challengeApi, type ChallengeCourse, type ChallengePerson } from './challengeApi'
import ChallengeCourseSelector from './ChallengeCourseSelector'
import './coins.css'

const number = (value: number) => new Intl.NumberFormat().format(value)
export { default as CoinWalletPanel, CoinWalletDetails } from './LearningWallet'

type LeaderboardView = 'overall' | 'daily' | 'course'
const leaderboardViews: { id: LeaderboardView; label: string }[] = [
  { id: 'overall', label: 'Overall value' }, { id: 'daily', label: 'Daily earnings' }, { id: 'course', label: 'Course-wise earnings' },
]

export function LeaderboardTabs({ value, onChange }: { value: LeaderboardView; onChange: (view: LeaderboardView) => void }) {
  return <div className="leaderboard-tabs" role="tablist" aria-label="Leaderboard rankings">
    {leaderboardViews.map((view, index) => <button key={view.id} id={`leaderboard-tab-${view.id}`} type="button" role="tab" aria-selected={value === view.id} aria-controls="leaderboard-results" tabIndex={value === view.id ? 0 : -1} onClick={() => onChange(view.id)} onKeyDown={event => {
      const next = event.key === 'ArrowRight' ? (index + 1) % leaderboardViews.length : event.key === 'ArrowLeft' ? (index + leaderboardViews.length - 1) % leaderboardViews.length : event.key === 'Home' ? 0 : event.key === 'End' ? leaderboardViews.length - 1 : null
      if (next !== null) { event.preventDefault(); onChange(leaderboardViews[next].id); document.getElementById(`leaderboard-tab-${leaderboardViews[next].id}`)?.focus() }
    }}>{view.label}</button>)}
  </div>
}

export function LeaderboardPosition({ rank, earned, period, course = false, bucket = false }: { rank: number | null; earned: number; period: LeaderboardPeriod; course?: boolean; bucket?: boolean }) {
  return <div className="leaderboard-position" aria-label={course ? 'Your course position' : period === 'daily' ? 'Your daily position' : 'Your overall position'}>
    <div><span>Your position</span><strong>{rank === null ? '—' : `#${rank}`}</strong></div>
    <div><span>{bucket ? 'Wallet value (XP)' : period === 'daily' ? 'XP earned today' : 'Total earned XP'}</span><strong><Zap className="cp-xp-icon" size={19}/>{number(earned)}</strong></div>
  </div>
}

export function LeaderboardSection({ period, courseId, online, refresh, onChallenge, onProfile }: {
  period: LeaderboardPeriod; courseId?: string; online: boolean; refresh: number; onChallenge: (person: ChallengePerson) => void; onProfile?: (key: string, isMe?: boolean) => void
}) {
  const [data, setData] = useState<LeaderboardResult | null>(null)
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const bucket = !courseId && period === 'overall'
  const title = courseId ? 'Course XP' : period === 'daily' ? 'Daily XP' : 'Overall XP'
  useEffect(() => {
    if (!online) { setLoading(false); return }
    let live = true
    setLoading(true); setError('')
    coinApi.leaders(courseId, offset, period).then(value => { if (live) setData(value) })
      .catch(reason => { if (live) setError(reason instanceof Error ? reason.message : 'Rankings could not be loaded.') })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [courseId, period, offset, online, refresh, retry])
  const score = data?.my_score ?? data?.my_earned ?? data?.items.find(row => row.is_me)?.score ?? 0
  const dateLabel = period === 'daily' && data?.date ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(`${data.date}T12:00:00`)) : ''
  return <section className="coin-panel leaderboard-period" aria-label={title}>
    <div className="coin-panel-heading"><div><h2><Trophy size={21}/>{title}</h2><small>{period === 'daily' ? `${dateLabel || 'Today'} · All courses` : courseId ? 'All time · Selected course' : 'Ranked by XP earned'}</small></div></div>
    {!online ? <p>Connect to load the leaderboard.</p> : loading ? <p role="status">Loading {title.toLowerCase()}…</p> : error ? <div role="alert"><p>{error}</p><button className="button subtle-button" onClick={() => setRetry(value => value + 1)}>Try again</button></div> : data && <>
      <LeaderboardPosition rank={data.my_rank} earned={score} period={period} course={Boolean(courseId)} bucket={bucket}/>
      {!data.items.length ? <p>{courseId ? 'No eligible learners in this course yet.' : 'No learners to rank yet.'}</p> : <LeaderboardTable rows={data.items} earningsLabel={period === 'daily' ? 'XP earned today' : courseId ? 'Course XP' : 'XP value'} regionLabel={`${title} leaderboard`} onChallenge={onChallenge} onProfile={onProfile} showChallenge={Boolean(courseId)}/>}
      <div className="coin-paging"><button className="button subtle-button" disabled={!offset} onClick={() => setOffset(value => Math.max(0, value - 25))}>Previous</button><span>Page {Math.floor(offset / 25) + 1}</span><button className="button subtle-button" disabled={data.next_offset === null} onClick={() => data.next_offset !== null && setOffset(data.next_offset)}>Next</button></div>
    </>}
  </section>
}

export default function CoinLeaderboard({ online, onChallenge, onProfile }: { online: boolean; onChallenge: (courseId: string, person: ChallengePerson) => void; onProfile: (key: string, isMe?: boolean) => void }) {
  const [view, setView] = useState<LeaderboardView>('overall')
  const [courses, setCourses] = useState<ChallengeCourse[]>([])
  const [courseId, setCourseId] = useState('')
  const [courseLoading, setCourseLoading] = useState(false)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    if (!online || view !== 'course') return
    let live = true
    setCourseLoading(true); setError('')
    challengeApi.courses().then(value => {
      if (live) { setCourses(value); setCourseId(current => value.some(item => item.id === current) ? current : value[0]?.id || '') }
    }).catch(reason => { if (live) setError(reason instanceof Error ? reason.message : 'Courses unavailable.') })
      .finally(() => { if (live) setCourseLoading(false) })
    return () => { live = false }
  }, [online, refresh, view])
  useEffect(() => {
    if (!online) return
    const update = () => setRefresh(value => value + 1)
    const timer = window.setInterval(update, 60000)
    window.addEventListener('focus', update); window.addEventListener('cloudpath:coins-changed', update); window.addEventListener('cloudpath:appearance-changed', update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); window.removeEventListener('cloudpath:coins-changed', update); window.removeEventListener('cloudpath:appearance-changed', update) }
  }, [online])
  return <section className="coin-leaderboard"><PageIntro compact eyebrow="LEARN AND COMPETE" title="Leaderboard" description={<>{view === 'overall' ? 'Ranked by total wallet value in XP.' : 'Ranked by earned XP.'} Equal XP totals share the same rank.</>} icon={Trophy}><button className="button subtle-button" disabled={!online || (view === 'course' && courseLoading)} onClick={() => coinsChanged()}><RefreshCw size={15}/>Refresh</button></PageIntro>
    <LeaderboardTabs value={view} onChange={setView}/>
    <div id="leaderboard-results" role="tabpanel" aria-labelledby={`leaderboard-tab-${view}`}>
    {view === 'course' ? <><section className="coin-panel leaderboard-course">
      <ChallengeCourseSelector courses={courses} value={courseId} disabled={!online || courseLoading} onChange={setCourseId}/>
      {error && <p role="alert">{error}</p>}{!online ? <p>Connect to load the leaderboard.</p> : courseLoading && !courseId ? <p role="status">Loading courses…</p> : !courseId && <p>Select a course you are learning or have completed.</p>}
    </section>
    {courseId && <LeaderboardSection key={courseId} period="overall" courseId={courseId} online={online} refresh={refresh} onProfile={onProfile} onChallenge={person => onChallenge(courseId, person)}/>}</> : <LeaderboardSection key={view} period={view} online={online} refresh={refresh} onProfile={onProfile} onChallenge={() => {}}/>}
    </div>
  </section>
}

export function LeaderboardTable({ rows, onChallenge, earningsLabel = 'Course XP', regionLabel = 'Course leaderboard', showChallenge = true, onProfile }: { rows: Leader[]; onChallenge: (person: ChallengePerson) => void; earningsLabel?: string; regionLabel?: string; showChallenge?: boolean; onProfile?: (key: string, isMe?: boolean) => void }) {
  return <div className="coin-table-wrap" role="region" aria-label={regionLabel} tabIndex={0}><table className="coin-leader-table"><thead><tr><th>Rank</th><th>Learner</th><th>Level</th><th>{earningsLabel}</th>{showChallenge && <th>Challenge</th>}</tr></thead><tbody>{rows.map((row, index) => <tr className={row.is_me ? 'coin-my-row' : ''} key={index}><td>#{row.rank}</td><td>{row.profile_key && !row.is_demo && onProfile ? <button className="coin-learner-profile-link" onClick={() => onProfile(row.profile_key!, row.is_me)} aria-label={`View ${row.display_name} profile`}><LearnerAvatar name={row.display_name} imageUrl={row.avatar_url} className="coin-learner-avatar"/>{row.display_name}{row.is_me ? ' (You)' : ''}</button> : <b className="coin-learner-label"><LearnerAvatar name={row.display_name} imageUrl={row.avatar_url} className="coin-learner-avatar"/>{row.display_name}{row.is_me ? ' (You)' : ''}</b>}{row.is_demo && <span className="coin-demo-badge">Demo</span>}{showChallenge && row.match_label && <small>Course label {row.match_label}</small>}</td><td>{row.level}</td><td><Zap className="cp-xp-icon" size={15}/> {number(row.score ?? row.earned)}</td>{showChallenge && <td>{row.is_demo ? 'Demo learner' : row.is_me ? 'Your position' : <button className="button subtle-button" disabled={!row.recipient_token} onClick={() => row.recipient_token && onChallenge({ display_name: row.display_name, match_label: row.match_label, selection_token: row.recipient_token })}>Challenge</button>}</td>}</tr>)}</tbody></table></div>
}
