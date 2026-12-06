import { ArrowRight, Check, Flame, RefreshCw } from 'lucide-react'
import type { WeeklyStreak } from '../api'
import { AdventureDialog, Progress, SpringButton } from './ui'

export default function StreakDetails({
  streak,
  week,
  error,
  online,
  refreshing,
  canLearn,
  onRefresh,
  onLearn,
  onClose,
}: {
  streak: number
  week: WeeklyStreak | null
  error: string
  online: boolean
  refreshing: boolean
  canLearn: boolean
  onRefresh: () => void
  onLearn: () => void
  onClose: () => void
}) {
  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const goal = Math.max(1, week?.goal_days ?? 4)
  const activeDays = week?.active_days_count ?? 0
  return (
    <AdventureDialog
      title="Your study streak"
      onClose={onClose}
      className="cp-streak-dialog"
    >
      <div className="cp-streak-heading">
        <span className="cp-streak-flame" aria-hidden="true">
          <Flame size={28} />
        </span>
        <div>
          <span className="adv-kicker">ONE DAY AT A TIME</span>
          <h2>Your study streak</h2>
        </div>
      </div>
      <div className="cp-streak-total">
        <strong>{streak}</strong>
        <span>day{streak === 1 ? '' : 's'} in a row</span>
      </div>
      <p className="cp-streak-description">
        Study on consecutive days to keep your streak going.
      </p>
      <div className="cp-streak-week-heading">
        <h3>This week</h3>
        <SpringButton
          className="adv-secondary cp-streak-refresh"
          aria-label="Refresh study streak"
          disabled={!online || refreshing}
          onClick={onRefresh}
        >
          <RefreshCw size={16} className={refreshing ? 'is-refreshing' : ''} />
        </SpringButton>
      </div>
      {week && (
        <>
          <ol className="cp-streak-week" aria-label="Weekly study activity">
            {week.days.map((day) => {
              const date = new Date(`${day.date}T12:00:00`)
              const label = new Intl.DateTimeFormat(undefined, {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              }).format(date)
              return (
                <li
                  key={day.date}
                  className={`${day.is_active ? 'is-active' : ''}${day.date === todayKey ? ' is-today' : ''}`}
                  aria-label={`${label}: ${day.is_active ? 'studied' : 'no activity recorded'}`}
                  aria-current={day.date === todayKey ? 'date' : undefined}
                >
                  <span>
                    {new Intl.DateTimeFormat(undefined, { weekday: 'short' })
                      .format(date)
                      .slice(0, 1)}
                  </span>
                  <b aria-hidden="true">
                    {day.is_active ? <Check size={17} /> : date.getDate()}
                  </b>
                  <i aria-hidden="true" />
                </li>
              )
            })}
          </ol>
          <div className="cp-streak-goal">
            <b>Weekly study goal</b>
            <span>
              {activeDays}/{goal} days
            </span>
          </div>
          <Progress
            value={(activeDays / goal) * 100}
            label="Weekly study goal"
            className="emerald"
          />
          <p className="cp-streak-goal-note">
            {activeDays >= goal
              ? 'Weekly goal reached. Keep the momentum going!'
              : `${goal - activeDays} more study day${goal - activeDays === 1 ? '' : 's'} to reach your goal.`}
          </p>
        </>
      )}
      <p className="cp-streak-status" role="status">
        {!online
          ? 'You’re offline. Reconnect to refresh your study activity.'
          : refreshing
            ? 'Refreshing your study activity…'
            : error
              ? 'Your study activity could not refresh. Try again.'
              : !week
                ? 'Your study activity is not available yet. Try refreshing.'
                : ''}
      </p>
      <SpringButton
        className="adv-primary cp-streak-learn"
        disabled={!canLearn}
        onClick={onLearn}
      >
        Continue learning <ArrowRight size={16} />
      </SpringButton>
    </AdventureDialog>
  )
}
