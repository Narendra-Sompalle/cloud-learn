import {
  Award,
  BookOpen,
  Map,
  MessageCircle,
  Swords,
  Trophy,
} from 'lucide-react'
import type { AdventureScreen } from './types'

export const destinations: {
  id: AdventureScreen
  label: string
  icon: typeof Map
  detail?: string
}[] = [
  { id: 'dashboard', label: 'Learn', icon: Map },
  { id: 'challenges', label: 'Challenges', icon: Swords, detail: '1v1' },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { id: 'discussions', label: 'Community', icon: MessageCircle },
  { id: 'mock-test', label: 'Practice Tests', icon: BookOpen },
  { id: 'certification-paths', label: 'Certifications', icon: Award },
]

