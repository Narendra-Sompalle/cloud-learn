import { useEffect, useState } from 'react'
import { AppState, Text, type StyleProp, type TextStyle } from 'react-native'
import { communityDate } from '@/domain/community'

export function RelativePostDate({ value, style }: { value: string; style?: StyleProp<TextStyle> }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      setNow(new Date())
      clearTimeout(timer)
      const midnight = new Date()
      midnight.setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight.getTime() - Date.now() + 50)
    }
    if (AppState.currentState === 'active') refresh()
    const subscription = AppState.addEventListener('change', state => {
      clearTimeout(timer)
      if (state === 'active') refresh()
    })
    return () => { clearTimeout(timer); subscription.remove() }
  }, [])
  const date = new Date(value), valid = Number.isFinite(date.getTime())
  return <Text testID="community-post-date" accessibilityLabel={valid ? date.toLocaleString() : 'Date unavailable'} style={style}>{communityDate(value, now)}</Text>
}
