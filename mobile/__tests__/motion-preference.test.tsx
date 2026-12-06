import { AccessibilityInfo, Animated, Text } from 'react-native'
import { act, render, waitFor } from '@testing-library/react-native'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { Reveal } from '@/components/Motion'
function Preference() { const reduced = useReducedMotion(); return <Text>{reduced ? 'Still' : 'Motion'}</Text> }
it('starts still and follows the device Reduce Motion preference and changes', async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true)
  let change: ((enabled: boolean) => void) | undefined
  const remove = jest.fn()
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation((_name, callback) => { change = callback; return { remove } })
  const screen = await render(<Preference/>)
  await waitFor(() => expect(screen.getByText('Still')).toBeTruthy())
  await act(async () => change?.(false))
  expect(screen.getByText('Motion')).toBeTruthy()
  await screen.unmount()
  expect(remove).toHaveBeenCalled()
  jest.restoreAllMocks()
})
it('replays content transitions for fresh data and stops them when Reduce Motion is enabled', async () => {
  const start = jest.fn(), stop = jest.fn()
  let change: ((enabled: boolean) => void) | undefined
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false)
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation((_name, callback) => { change = callback; return { remove: jest.fn() } })
  const timing = jest.spyOn(Animated, 'timing').mockReturnValue({ start, stop, reset: jest.fn() })
  try {
    const screen = await render(<Reveal replayKey={1}><Text>Rankings</Text></Reveal>)
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    await screen.rerender(<Reveal replayKey={2}><Text>New rankings</Text></Reveal>)
    await waitFor(() => expect(start).toHaveBeenCalledTimes(2))
    await act(async () => change?.(true))
    await screen.rerender(<Reveal replayKey={3}><Text>Still rankings</Text></Reveal>)
    expect(timing).toHaveBeenCalledTimes(2)
    expect(stop).toHaveBeenCalledTimes(2)
    await screen.unmount()
  } finally { jest.restoreAllMocks() }
})
it('shares one native listener across multiple animated consumers', async () => {
  const listener = jest.spyOn(AccessibilityInfo, 'addEventListener')
  const read = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true)
  listener.mockClear(); read.mockClear()
  try {
    const screen = await render(<><Preference/><Preference/><Preference/></>)
    expect(screen.getAllByText('Still')).toHaveLength(3)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledTimes(1)
    await screen.unmount()
  } finally { jest.restoreAllMocks() }
})
it('does not let a late preference read override a newer Reduce Motion event', async () => {
  let resolve!: (value: boolean) => void
  let change!: (value: boolean) => void
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => new Promise(done => { resolve = done }))
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation((_name, callback) => { change = callback; return { remove: jest.fn() } })
  try {
    const screen = await render(<Preference/>)
    await act(async () => change(true))
    await act(async () => resolve(false))
    expect(screen.getByText('Still')).toBeTruthy()
    await screen.unmount()
  } finally { jest.restoreAllMocks() }
})
