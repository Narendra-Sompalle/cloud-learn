import { fireEvent, render, waitFor } from '@testing-library/react-native'
import CatalogScreen from '@/app/index'

const mockGetCatalog = jest.fn()

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: (effect: () => unknown) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, ready: true }) }))
jest.mock('@/services/api', () => ({
  assetUrl: (value?: string) => value,
  ApiError: class ApiError extends Error { status?: number },
  getCatalog: (...args: unknown[]) => mockGetCatalog(...args),
  getLearnerCatalog: jest.fn(),
  getLearnerDashboard: jest.fn(),
  pathHours: () => 0,
  pathProvider: (path: { provider?: string }) => path.provider ?? 'Provider',
  pathTitle: (path: { name?: string; title?: string }) => path.name ?? path.title ?? 'Learning path',
}))

describe('catalog screen', () => {
  beforeEach(() => mockGetCatalog.mockReset())

  it('shows an empty catalog as an empty state', async () => {
    mockGetCatalog.mockResolvedValueOnce([])
    const screen = await render(<CatalogScreen />)
    await waitFor(() => expect(screen.getByText('No paths published yet')).toBeTruthy())
    expect(screen.getByText('Published learning paths will appear here.')).toBeTruthy()
  })

  it('filters returned paths and shows the no-match state', async () => {
    mockGetCatalog.mockResolvedValueOnce([
      { id: 'aws', name: 'AWS Fundamentals', provider: 'AWS', topic_count: 3 },
      { id: 'azure', name: 'Azure Basics', provider: 'Microsoft Azure', topic_count: 2 },
    ])
    const screen = await render(<CatalogScreen />)
    await waitFor(() => expect(screen.getByText('AWS Fundamentals')).toBeTruthy())
    await fireEvent.changeText(screen.getByLabelText('Search learning paths'), 'Google')
    await waitFor(() => expect(screen.getByText('No matching paths')).toBeTruthy())
    expect(screen.queryByText('AWS Fundamentals')).toBeNull()
  })

  it('filters the backend catalog by provider and course level', async () => {
    mockGetCatalog.mockResolvedValueOnce([
      { id: 'aws', name: 'AWS Fundamentals', provider: 'AWS', level: 'Beginner', topic_count: 3 },
      { id: 'azure', name: 'Azure Architect', provider: 'Microsoft Azure', level: 'Advanced', topic_count: 2 },
    ])
    const screen = await render(<CatalogScreen />)
    await waitFor(() => expect(screen.getByText('Azure Architect')).toBeTruthy())
    await fireEvent.press(screen.getByLabelText('Filter by provider AWS'))
    expect(screen.getByText('AWS Fundamentals')).toBeTruthy()
    expect(screen.queryByText('Azure Architect')).toBeNull()
    await fireEvent.press(screen.getByLabelText('Filter by provider All providers'))
    await fireEvent.press(screen.getByLabelText('Filter by level Advanced'))
    expect(screen.getByText('Azure Architect')).toBeTruthy()
    expect(screen.queryByText('AWS Fundamentals')).toBeNull()
  })

  it('shows a recoverable network error and retries', async () => {
    mockGetCatalog.mockRejectedValueOnce(new Error('offline'))
    mockGetCatalog.mockResolvedValueOnce([{ id: 'path-a', name: 'Recovery path', provider: 'Cloud', topic_count: 1 }])
    const screen = await render(<CatalogScreen />)
    await waitFor(() => expect(screen.getByText('Can’t connect right now')).toBeTruthy())
    fireEvent.press(screen.getByText('Try again'))
    await waitFor(() => expect(screen.getByText('Recovery path')).toBeTruthy())
    expect(mockGetCatalog).toHaveBeenCalledTimes(2)
  })
})
