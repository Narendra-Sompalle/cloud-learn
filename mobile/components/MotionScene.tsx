import { useCallback, useState, type ReactNode } from 'react'
import { useFocusEffect } from 'expo-router'
import { Platform, View } from 'react-native'
import { MotionVisibility, Reveal } from './Motion'

/** Stop decorative loops on hidden stack screens without remounting screen state. */
export function MotionScene({ children }: { children: ReactNode }) {
  const [focused, setFocused] = useState(false)
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false) }, []))
  return <MotionVisibility.Provider value={focused}>{Platform.OS === 'web' ? <Reveal testID="screen-transition" when={focused} variant="fade" style={{ flex: 1 }}>{children}</Reveal> : <View style={{ flex: 1 }}>{children}</View>}</MotionVisibility.Provider>
}
