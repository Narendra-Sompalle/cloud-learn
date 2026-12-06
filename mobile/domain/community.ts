export function discussionTags(value: string): { tags: string[]; error: string } {
  const tags = [...new Set(value.split(/[,\s]+/).map(tag => tag.trim().replace(/^#+/, '').toLowerCase()).filter(Boolean))]
  if (tags.length > 10) return { tags, error: 'Use up to 10 tags.' }
  if (tags.some(tag => !/^[a-z0-9][a-z0-9+.#-]{0,29}$/.test(tag))) return { tags, error: 'Tags must be 1–30 characters, start with a letter or number, and use a–z, 0–9, +, ., # or -.' }
  return { tags, error: '' }
}

/** Calendar dates in the reader's timezone; a DST change is not an extra/missing day. */
export function communityDate(value: string, now = new Date()): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return 'Date unavailable'
  const day = (item: Date) => Date.UTC(item.getFullYear(), item.getMonth(), item.getDate())
  const days = Math.round((day(now) - day(date)) / 86_400_000)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  let months = (now.getFullYear() - date.getFullYear()) * 12 + now.getMonth() - date.getMonth()
  const anniversaryDay = Math.min(date.getDate(), new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())
  if (now.getDate() < anniversaryDay) months--
  const years = Math.floor(months / 12)
  if (years >= 1) return `${years} ${years === 1 ? 'year' : 'years'} ago`
  if (months >= 1) return `${months} ${months === 1 ? 'month' : 'months'} ago`
  return `${days} days ago`
}
