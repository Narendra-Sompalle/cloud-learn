import { act, fireEvent, render } from '@testing-library/react-native'
import { Animated, AppState, Text, type AppStateStatus } from 'react-native'
import { Float, MotionPressable, MotionVisibility, Pulse, Reveal, ThinkingDots } from '@/components/Motion'
import { useReducedMotion } from '@/hooks/useReducedMotion'
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: jest.fn(() => false) }))
const originalState = AppState.currentState
const listeners = new Set<(state: AppStateStatus) => void>()
beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(useReducedMotion).mockReturnValue(false)
  AppState.currentState = 'active'
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_name, callback) => {
    listeners.add(callback)
    return { remove: () => listeners.delete(callback) }
  })
})
afterEach(() => { jest.restoreAllMocks(); listeners.clear(); AppState.currentState = originalState })
const animation = () => ({ start: jest.fn(), stop: jest.fn(), reset: jest.fn() })
it('preserves immediate actions and press callbacks while springing on release', async () => {
  const press = jest.fn(), down = jest.fn(), up = jest.fn()
  const timing = jest.spyOn(Animated, 'timing').mockReturnValue(animation())
  const spring = jest.spyOn(Animated, 'spring').mockReturnValue(animation())
  const screen = await render(<MotionPressable accessibilityRole="button" onPress={press} onPressIn={down} onPressOut={up}><Text>Save</Text></MotionPressable>)
  const button = screen.getByRole('button', { name: 'Save' })
  const event = { nativeEvent: { pageX: 10, pageY: 10 } }
  await fireEvent(button, 'pressIn', event)
  expect(down).toHaveBeenCalledWith(event)
  expect(timing).toHaveBeenCalledTimes(1)
  await fireEvent.press(button)
  expect(press).toHaveBeenCalledTimes(1)
  await fireEvent(button, 'pressOut', event)
  expect(up).toHaveBeenCalledWith(event)
  expect(spring).toHaveBeenCalledTimes(1)
  await screen.unmount()
})
it('keeps controls functional without animated feedback under Reduce Motion', async () => {
  jest.mocked(useReducedMotion).mockReturnValue(true)
  const press = jest.fn(), timing = jest.spyOn(Animated, 'timing'), spring = jest.spyOn(Animated, 'spring')
  const screen = await render(<MotionPressable accessibilityRole="button" onPress={press}><Text>Continue</Text></MotionPressable>)
  const button = screen.getByRole('button', { name: 'Continue' })
  await fireEvent(button, 'pressIn', {})
  await fireEvent.press(button)
  await fireEvent(button, 'pressOut', {})
  expect(press).toHaveBeenCalledTimes(1)
  expect(timing).not.toHaveBeenCalled()
  expect(spring).not.toHaveBeenCalled()
  await screen.unmount()
})
it('stops decorative loops on hidden screens and in the background, and restarts on return', async () => {
  const loop = jest.spyOn(Animated, 'loop').mockImplementation(() => animation())
  const content = <><Float><Text>Mascot</Text></Float><Pulse><Text>Next lesson</Text></Pulse><ThinkingDots/></>
  const screen = await render(<MotionVisibility.Provider value>{content}</MotionVisibility.Provider>)
  expect(loop).toHaveBeenCalledTimes(3)
  const first = loop.mock.results.map(result => result.value)
  await screen.rerender(<MotionVisibility.Provider value={false}>{content}</MotionVisibility.Provider>)
  first.forEach(item => expect(item.stop).toHaveBeenCalledTimes(1))
  await screen.rerender(<MotionVisibility.Provider value>{content}</MotionVisibility.Provider>)
  expect(loop).toHaveBeenCalledTimes(6)
  const second = loop.mock.results.slice(3).map(result => result.value)
  await act(async () => listeners.forEach(listener => listener('background')))
  second.forEach(item => expect(item.stop).toHaveBeenCalledTimes(1))
  await act(async () => listeners.forEach(listener => listener('active')))
  expect(loop).toHaveBeenCalledTimes(9)
  await screen.unmount()
  loop.mock.results.slice(6).forEach(item => expect(item.value.stop).toHaveBeenCalledTimes(1))
})
it('does not replay entrances when typing or streaming changes child text', async () => {
  const timing = jest.spyOn(Animated, 'timing').mockReturnValue(animation())
  const screen = await render(<Reveal replayKey="same-question"><Text>Explain cloud</Text></Reveal>)
  expect(timing).toHaveBeenCalledTimes(1)
  await screen.rerender(<Reveal replayKey="same-question"><Text>Explain cloud services</Text></Reveal>)
  expect(timing).toHaveBeenCalledTimes(1)
  await screen.rerender(<Reveal replayKey="next-question"><Text>Next question</Text></Reveal>)
  expect(timing).toHaveBeenCalledTimes(2)
  await screen.unmount()
})
