import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import { Platform } from 'react-native'
import { LessonVideo } from '@/components/LessonVideo'
import { lessonDocument } from '@/domain/lesson-document'
import { prepareLessonVideo, videoUrl } from '@/services/lesson-video'
const mockPlay = jest.fn(), mockPause = jest.fn(), mockRemove = jest.fn()
let mockActive = true, mockStatus: ((event: { status: string }) => void) | undefined
const mockPlayer = { status: 'readyToPlay', loop: false, play: mockPlay, pause: mockPause, addListener: jest.fn((_event, callback) => { mockStatus = callback; return { remove: mockRemove } }) }
const mockFiles: { uri: string; exists: boolean; write: jest.Mock; delete: jest.Mock }[] = []
jest.mock('expo-video', () => ({ useVideoPlayer: (_source: unknown, setup: (player: unknown) => void) => { setup(mockPlayer); return mockPlayer }, VideoView: (props: unknown) => require('react').createElement(require('react-native').View, props) }))
jest.mock('expo-file-system', () => ({ Paths: { cache: 'file:///cache/' }, File: class { uri: string; exists = true; write = jest.fn(async () => {}); delete = jest.fn(); constructor(_root: string, name: string) { this.uri = `file:///cache/${name}`; mockFiles.push(this) } } }))
jest.mock('expo-router', () => ({ useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/hooks/useAppActive', () => ({ useAppActive: () => mockActive }))
jest.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }))
const media = { id: '0', kind: 'video' as const, title: 'Cloud concepts video', sources: [{ url: 'https://example.invalid/lesson.mp4' }] }
beforeEach(() => { jest.clearAllMocks(); mockActive = true; mockStatus = undefined; mockFiles.length = 0 })
afterEach(() => jest.restoreAllMocks())

it('preserves videos appended after the HTML document and keeps embedded bytes out of the rendered markup', () => {
  const article = lessonDocument({ id: 'topic', title: 'Cloud', content_html: '<html><body><h1>Cloud</h1><p>Read first.</p></body></html><video controls title="Cloud concepts video"><source src="data:video/mp4;base64,AAAA" type="video/mp4"></video>' })
  expect(article.media).toHaveLength(1)
  expect(article.media[0].sources[0].url).toBe('data:video/mp4;base64,AAAA')
  expect(article.html).toContain('<lesson-video data-media-id="0">')
  expect(article.html).not.toContain('base64')
  expect(article.html.indexOf('Read first.')).toBeLessThan(article.html.indexOf('lesson-video'))
})
it('preserves hosted video links and shows unavailable media instead of dropping it silently', () => {
  const article = lessonDocument({ id: 'topic', title: 'Cloud', content_html: '<iframe src="https://www.youtube.com/embed/abc" title="Cloud overview"></iframe><video src="javascript:alert(1)"></video>' })
  expect(article.media[0]).toMatchObject({ kind: 'external', title: 'Cloud overview' })
  expect(article.media[1].sources).toEqual([])
  expect(videoUrl('javascript:alert(1)')).toBeUndefined()
})
it('prepares embedded native media in the cache and removes it when released', async () => {
  jest.replaceProperty(Platform, 'OS', 'ios')
  const prepared = await prepareLessonVideo('data:video/mp4;base64,AAAA')
  expect(mockFiles[0].write).toHaveBeenCalledWith('AAAA', { encoding: 'base64' })
  expect(prepared.uri).toMatch(/^file:\/\/\/cache\/cloudpath-lesson-.*\.mp4$/)
  prepared.dispose()
  expect(mockFiles[0].delete).toHaveBeenCalledTimes(1)
})
it('only starts after a tap and pauses for the bot, backgrounding and leaving the lesson', async () => {
  const screen = await render(<LessonVideo media={media}/>)
  expect(mockPlay).not.toHaveBeenCalled()
  await fireEvent.press(screen.getByRole('button', { name: 'Play Cloud concepts video' }))
  await waitFor(() => expect(screen.getByTestId('lesson-native-video')).toBeTruthy())
  expect(mockPlay).toHaveBeenCalledTimes(1)
  await screen.rerender(<LessonVideo media={media} paused/>)
  expect(mockPause).toHaveBeenCalled()
  const before = mockPause.mock.calls.length
  mockActive = false
  await screen.rerender(<LessonVideo media={media}/>)
  expect(mockPause.mock.calls.length).toBeGreaterThan(before)
  await screen.unmount()
  expect(mockRemove).toHaveBeenCalled()
  expect(mockPlay).toHaveBeenCalledTimes(1)
})
it('offers retry when the player reports a failure', async () => {
  const screen = await render(<LessonVideo media={media}/>)
  await fireEvent.press(screen.getByRole('button', { name: 'Play Cloud concepts video' }))
  await waitFor(() => expect(mockStatus).toBeDefined())
  await act(async () => mockStatus?.({ status: 'error' }))
  expect(screen.getByText(/This video could not play/)).toBeTruthy()
  await fireEvent.press(screen.getByRole('button', { name: 'Retry Cloud concepts video' }))
  await waitFor(() => expect(mockPlay).toHaveBeenCalledTimes(2))
})
