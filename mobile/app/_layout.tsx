import type { ReactNode } from 'react'
import { MotionScene } from '@/components/MotionScene'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { Stack } from 'expo-router'
import { StatusBar, View } from 'react-native'
import { AppFrame } from '@/components/AppFrame'
import { BottomNavigation } from '@/components/BottomNavigation'
import { LearningNavigationProvider } from '@/contexts/NavigationContext'
import { LearnerProvider } from '@/contexts/LearnerContext'
import { AuthProvider } from '@/contexts/AuthContext'

const renderMotionScene = ({ children }: { children: ReactNode }) => <MotionScene>{children}</MotionScene>

export default function RootLayout() {
  const reduced = useReducedMotion()
  return (
    <AuthProvider><LearnerProvider><LearningNavigationProvider><AppFrame><View style={{ flex: 1 }}>
      <StatusBar barStyle="dark-content" />
      <Stack screenLayout={renderMotionScene} screenOptions={{ animation: reduced ? 'none' : 'fade_from_bottom', animationDuration: 240, headerShown: false, contentStyle: { backgroundColor: '#F7F9FC' } }}>
        <Stack.Screen name="index" options={{ animation: reduced ? 'none' : 'fade' }} />
        <Stack.Screen name="learn" options={{ animation: reduced ? 'none' : 'fade' }} />
        <Stack.Screen name="leaderboard" options={{ animation: reduced ? 'none' : 'fade' }} />
        <Stack.Screen name="login" options={{ presentation: 'modal', animation: reduced ? 'none' : 'slide_from_bottom' }} />
        <Stack.Screen name="path/[id]" options={{ presentation: 'card' }} />
        <Stack.Screen name="lesson/[pathId]/[topicId]" />
        <Stack.Screen name="quiz/[pathId]/[topicId]" />
        <Stack.Screen name="profile" options={{ animation: reduced ? 'none' : 'fade' }} />
        <Stack.Screen name="wallet" />
        <Stack.Screen name="notifications" />
        <Stack.Screen name="connections" />
        <Stack.Screen name="learner/[key]" />
        <Stack.Screen name="challenges" />
        <Stack.Screen name="challenge/[id]" />
        <Stack.Screen name="practice" options={{ animation: reduced ? 'none' : 'fade' }} />
        <Stack.Screen name="practice-tests" />
        <Stack.Screen name="final-exam/[pathId]" />
        <Stack.Screen name="community" options={{ animation: reduced ? 'none' : 'fade' }} />
        <Stack.Screen name="discussions" options={{ animation: reduced ? 'none' : 'fade' }} />
        <Stack.Screen name="discussion/[id]" />
        <Stack.Screen name="help" />
      </Stack>
    </View><BottomNavigation/></AppFrame></LearningNavigationProvider></LearnerProvider></AuthProvider>
  )
}
