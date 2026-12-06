import { useSyncExternalStore } from 'react'
import { AccessibilityInfo } from 'react-native'
// Share one native preference subscription across all animated controls.
let reduced = true
let generation = 0
let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined
const listeners = new Set<() => void>()
function update(value: boolean) {
  if (reduced === value) return
  reduced = value
  listeners.forEach(listener => listener())
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    const ticket = ++generation
    subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { generation++; update(value) })
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (ticket === generation && listeners.size) update(value)
    }).catch(() => {})
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size) {
      subscription?.remove(); subscription = undefined
      generation++; reduced = true
    }
  }
}
/** Start still until the device preference is known, including after remount. */
export function useReducedMotion() { return useSyncExternalStore(subscribe, () => reduced, () => true) }
