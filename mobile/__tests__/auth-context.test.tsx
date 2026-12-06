import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { Text, View } from 'react-native'
import { AuthProvider, useAuth } from '@/contexts/AuthContext'
import { ApiError, getSession, signIn, signOut } from '@/services/api'

jest.mock('@/services/api', () => ({
  ApiError: class ApiError extends Error { status?: number; constructor(message: string, status?: number) { super(message); this.status = status; this.name = 'ApiError' } },
  getSession: jest.fn(),
  signIn: jest.fn(),
  signUp: jest.fn(),
  signOut: jest.fn(),
  subscribeToAuthExpiry: jest.fn(() => () => undefined),
}))

const learner = { id: 'user-1', learner_id: 'learner-1', email: 'learner@example.com', display_name: 'Learner', is_admin: false }

function Harness() {
  const auth = useAuth()
  return <View>
    <Text>{auth.ready ? 'ready' : 'checking'}</Text>
    <Text>{auth.user?.learner_id ?? 'signed-out'}</Text>
    <Text>{auth.sessionError}</Text>
    <Text onPress={() => void auth.signOutCurrentUser().catch(() => undefined)}>logout</Text>
    <Text onPress={() => void auth.refreshSession()}>retry</Text>
    <Text onPress={() => void auth.signInWithPassword('learner@example.com', 'password').catch(() => undefined)}>login</Text>
  </View>
}

describe('AuthProvider session handling', () => {
  beforeEach(() => jest.clearAllMocks())

  it('keeps a network failure distinct from signed out and can recover on retry', async () => {
    jest.mocked(getSession).mockRejectedValueOnce(new ApiError('Network unavailable')).mockResolvedValueOnce(learner)
    await render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByText('Network unavailable')).toBeTruthy())
    expect(screen.getByText('signed-out')).toBeTruthy()
    await fireEvent.press(screen.getByText('retry'))
    await waitFor(() => expect(screen.getByText('learner-1')).toBeTruthy())
    expect(screen.queryByText('Network unavailable')).toBeNull()
  })

  it('verifies the account session after login before exposing the learner', async () => {
    jest.mocked(signIn).mockResolvedValue(learner)
    jest.mocked(getSession).mockResolvedValue(learner)
    await render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByText('ready')).toBeTruthy())
    await fireEvent.press(screen.getByText('login'))
    await waitFor(() => expect(screen.getByText('learner-1')).toBeTruthy())
    expect(getSession).toHaveBeenCalledTimes(2)
  })

  it('rejects a login when the session belongs to a different learner', async () => {
    jest.mocked(signIn).mockResolvedValue(learner)
    jest.mocked(getSession).mockRejectedValueOnce(new ApiError('Authentication required', 401)).mockResolvedValueOnce({ ...learner, learner_id: 'other-learner' })
    await render(<AuthProvider><Harness /></AuthProvider>)
    await waitFor(() => expect(screen.getByText('ready')).toBeTruthy())
    await fireEvent.press(screen.getByText('login'))
    await waitFor(() => expect(getSession).toHaveBeenCalledTimes(2))
    expect(screen.getByText('signed-out')).toBeTruthy()
  })
})

it('keeps the learner signed in when server logout fails instead of claiming revocation', async () => {
  jest.mocked(getSession).mockResolvedValue(learner)
  jest.mocked(signOut).mockRejectedValueOnce(new ApiError('Network unavailable'))
  await render(<AuthProvider><Harness/></AuthProvider>)
  await waitFor(() => expect(screen.getByText('learner-1')).toBeTruthy())
  await fireEvent.press(screen.getByText('logout'))
  expect(screen.getByText('learner-1')).toBeTruthy()
})
it('ignores an older session-restore response after a new login has completed', async () => {
  let resolveOld!: (value: typeof learner) => void
  jest.mocked(getSession).mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve })).mockResolvedValueOnce(learner)
  jest.mocked(signIn).mockResolvedValue(learner)
  await render(<AuthProvider><Harness/></AuthProvider>)
  await fireEvent.press(screen.getByText('login'))
  await waitFor(() => expect(screen.getByText('learner-1')).toBeTruthy())
  resolveOld({ ...learner, learner_id: 'old-learner' })
  await waitFor(() => expect(screen.queryByText('old-learner')).toBeNull())
  expect(screen.getByText('learner-1')).toBeTruthy()
})
