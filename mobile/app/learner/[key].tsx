import { MotionPressable as Pressable } from '@/components/Motion'
import { accountScoped } from '@/components/accountScoped'
import { useCallback, useState } from 'react'
import { RefreshControl, ScrollView, Text, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { AccountRequired } from '@/components/AccountRequired'
import { MobileHeader } from '@/components/MobileHeader'
import { LearnerAvatar } from '@/components/LearnerAvatar'
import { LoadState, sectionStyles as s } from '@/components/SectionUI'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { learnerApi, type LearnerProfile } from '@/services/learner'
function LearnerProfileScreen() {
  const { key } = useLocalSearchParams<{ key: string }>()
  const { user } = useAuth()
  const account = useLearner()
  const [profile, setProfile] = useState<LearnerProfile | null>(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useFocusEffect(useCallback(() => {
    let live = true
    setProfile(null); setError('')
    if (user && key) { setLoading(true); void learnerApi.profile(key).then(value => { if (live) setProfile(value) }).catch(reason => { if (live) setError(reason instanceof Error ? reason.message : 'Could not load profile.') }).finally(() => { if (live) setLoading(false) }) }
    return () => { live = false }
  }, [user?.id, key]))
  const update = async () => {
    if (!profile || busy) return
    setBusy(true); setError('')
    try { setProfile(await learnerApi.follow(key, profile.relationship === 'none')); await account?.refresh() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not update follow status.') }
    finally { setBusy(false) }
  }
  return <SafeAreaView style={s.safe} edges={['top', 'bottom']}><ScrollView contentContainerStyle={s.content}><MobileHeader/><Text style={s.title}>Learner profile</Text><AccountRequired><LoadState loading={loading} error={error} onRetry={() => { if (key) { setLoading(true); void learnerApi.profile(key).then(setProfile).catch(reason => setError(reason.message)).finally(() => setLoading(false)) } }}/>{profile ? <View style={s.card}><LearnerAvatar profileKey={profile.profile_key} name={profile.display_name} size={80}/><Text style={s.title}>{profile.display_name}</Text>{profile.can_view_profile ? <><Text style={s.copy}>{profile.level} · {profile.xp ?? '—'} XP</Text>{profile.can_view_connections ? <Text style={s.copy}>{profile.followers_count} followers · {profile.following_count} following</Text> : null}</> : <Text style={s.copy}>This learner's profile is private.</Text>}{!profile.is_me && (profile.can_follow || profile.relationship !== 'none') ? <Pressable accessibilityRole="button" disabled={busy} onPress={() => void update()} style={s.button}><Text style={s.buttonText}>{busy ? 'Updating…' : profile.relationship === 'accepted' ? 'Unfollow' : profile.relationship === 'pending' ? 'Cancel follow request' : 'Request to follow'}</Text></Pressable> : null}</View> : null}</AccountRequired></ScrollView></SafeAreaView>
}

export default accountScoped(LearnerProfileScreen)
