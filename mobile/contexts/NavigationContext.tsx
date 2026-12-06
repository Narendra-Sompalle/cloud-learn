import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useFocusEffect } from 'expo-router'
const Context = createContext<{ focused: boolean; setFocused: (value: boolean) => void } | null>(null)
export function LearningNavigationProvider({ children }: { children: ReactNode }) {
  const [focused, setFocused] = useState(false)
  const value = useMemo(() => ({ focused, setFocused }), [focused])
  return <Context.Provider value={value}>{children}</Context.Provider>
}
export function useLearningNavigation() { return useContext(Context) }
export function useFocusedLearning(active: boolean) {
  const context = useLearningNavigation()
  const setFocused = context?.setFocused
  useFocusEffect(useCallback(() => { setFocused?.(active); return () => setFocused?.(false) }, [active, setFocused]))
}
