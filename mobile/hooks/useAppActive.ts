import { useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
const listeners = new Set<() => void>()
let active = AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
let subscription: ReturnType<typeof AppState.addEventListener> | undefined
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    active = AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
    subscription = AppState.addEventListener('change', state => {
      const next = state === 'active'
      if (next !== active) { active = next; listeners.forEach(notify => notify()) }
    })
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size) { subscription?.remove(); subscription = undefined }
  }
}
export function useAppActive() { return useSyncExternalStore(subscribe, () => active, () => false) }
