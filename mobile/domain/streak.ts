export type WeeklyStreak = {
  current_streak_days: number
  active_days_count: number
  goal_days: number
  days: { date: string; is_active: boolean }[]
}

/** Validate the server snapshot; never infer a missing streak as zero. */
export function weeklyStreak(value: unknown): WeeklyStreak | null {
  if (!value || typeof value !== 'object') return null
  const week = value as WeeklyStreak
  if (!Number.isInteger(week.current_streak_days) || week.current_streak_days < 0 ||
      !Number.isInteger(week.active_days_count) || week.active_days_count < 0 || week.active_days_count > 7 ||
      !Number.isInteger(week.goal_days) || week.goal_days < 1 || week.goal_days > 7 ||
      !Array.isArray(week.days) || week.days.length !== 7) return null
  const validDays = week.days.every(day => day && typeof day.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day.date) &&
    Number.isFinite(new Date(`${day.date}T12:00:00`).getTime()) && localDateKey(new Date(`${day.date}T12:00:00`)) === day.date && typeof day.is_active === 'boolean')
  if (!validDays || new Set(week.days.map(day => day.date)).size !== 7) return null
  return week
}

export function localDateKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
