import { fireEvent, render } from '@testing-library/react-native'
import LoginScreen from '@/app/login'

const mockSignUp = jest.fn()
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() }, useLocalSearchParams: () => ({ mode: 'signup' }) }))
jest.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ signUpWithPassword: mockSignUp, signInWithPassword: jest.fn() }) }))
it('keeps registration on screen without sending mismatched passwords', async () => {
  const screen = await render(<LoginScreen />)
  await fireEvent.changeText(screen.getByLabelText('Full name'), 'Learner')
  await fireEvent.changeText(screen.getByLabelText('Email'), 'learner@example.com')
  await fireEvent.changeText(screen.getByLabelText('Password'), 'test-password')
  await fireEvent.changeText(screen.getByLabelText('Confirm password'), 'different-password')
  await fireEvent.press(screen.getByRole('button', { name: 'Create account' }))
  expect(screen.getByText('Passwords do not match.')).toBeTruthy()
  expect(mockSignUp).not.toHaveBeenCalled()
})
