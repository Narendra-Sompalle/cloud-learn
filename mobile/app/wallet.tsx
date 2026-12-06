import { accountScoped } from '@/components/accountScoped'
import { RefreshControl, ScrollView, Text } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ContextBack } from '@/components/ContextBack'
import { WalletPanel } from '@/components/WalletPanel'
import { AccountRequired } from '@/components/AccountRequired'
import { sectionStyles as s } from '@/components/SectionUI'
import { useLearner } from '@/contexts/LearnerContext'
function WalletScreen() {
  const account = useLearner()
  return <SafeAreaView style={s.safe} edges={['top', 'bottom']}><ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={Boolean(account?.loading)} onRefresh={() => void account?.refresh()}/>}><ContextBack label="Profile" to="/profile"/><Text style={s.kicker}>YOUR LEARNING REWARDS</Text><Text style={s.title}>Learning wallet</Text><Text style={s.subtitle}>Your XP, level rewards and learning history.</Text><AccountRequired><WalletPanel/></AccountRequired></ScrollView></SafeAreaView>
}

export default accountScoped(WalletScreen)
