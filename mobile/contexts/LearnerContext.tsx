import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState } from 'react-native'
import { useAuth } from './AuthContext'
import { getLearnerDashboard } from '@/services/api'
import { learnerApi, type Wallet, type LearnerProfile, type NotificationInbox } from '@/services/learner'

type LearnerData = { wallet: Wallet | null; profile: LearnerProfile | null; dashboard: Record<string, any> | null; inbox: NotificationInbox | null }
type Value = LearnerData & { loading: boolean; errors: string[]; refresh: () => Promise<void> }
const empty: LearnerData = { wallet: null, profile: null, dashboard: null, inbox: null }
const Context = createContext<Value | null>(null)
export function LearnerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  return <AccountData learnerId={user?.learner_id}>{children}</AccountData>
}
function AccountData({ children, learnerId }: { children: ReactNode; learnerId?: string }) {
  const [data, setData] = useState<{ owner?: string; value: LearnerData }>({ value: empty })
  const [loading, setLoading] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    if (!learnerId) return
    const id = ++generation.current
    setLoading(true); setErrors([])
    const results = await Promise.allSettled([learnerApi.wallet(), learnerApi.profile(), getLearnerDashboard(learnerId), learnerApi.notifications()])
    if (id !== generation.current) return
    const [wallet, profile, dashboard, inbox] = results
    setData(snapshot => {
      const previous = snapshot.owner === learnerId ? snapshot.value : empty
      return { owner: learnerId, value: {
      wallet: wallet.status === 'fulfilled' ? wallet.value : previous.wallet,
      profile: profile.status === 'fulfilled' ? profile.value : previous.profile,
      dashboard: dashboard.status === 'fulfilled' ? dashboard.value : previous.dashboard,
      inbox: inbox.status === 'fulfilled' ? inbox.value : previous.inbox,
    } } })
    setErrors(results.flatMap((result, index) => result.status === 'rejected' ? [`${['Wallet', 'Profile', 'Study streak', 'Notifications'][index]}: ${result.reason instanceof Error ? result.reason.message : 'could not refresh'}`] : []))
    setLoading(false)
  }, [learnerId])
  useEffect(() => {
    void refresh()
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh() })
    return () => { generation.current++; subscription.remove() }
  }, [refresh])
  return <Context.Provider value={{ ...(data.owner === learnerId ? data.value : empty), loading, errors: data.owner === learnerId ? errors : [], refresh }}>{children}</Context.Provider>
}
export function useLearner() { return useContext(Context) }
