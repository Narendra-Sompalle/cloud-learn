import { MotionPressable as Pressable } from '@/components/Motion'
import type { ReactNode } from 'react'
import { ActivityIndicator, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useAuth } from '@/contexts/AuthContext'
import { sectionStyles as s } from './SectionUI'
export function AccountRequired({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth()
  const router = useRouter()
  if (!ready) return <ActivityIndicator color="#2E95DF"/>
  if (!user) return <View style={s.card}><Text style={s.cardTitle}>Sign in to continue</Text><Text style={s.copy}>Use your Cloud Learning account to sync with the web application.</Text><Pressable accessibilityRole="button" onPress={() => router.push('/login')} style={s.button}><Text style={s.buttonText}>Log in</Text></Pressable></View>
  return children
}
