import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth } from '@/contexts/AuthContext'
import { addExternalCertification, ApiError, changePassword, createCertificateShare, deleteExternalCertification, exportCertificatePdf, getExternalCertifications, getLearnerCertificates, getLearnerDashboard, getProgress, getStudyGoal, revokeCertificateShare, updateStudyGoal, type LearnerProgress } from '@/services/api'
import { SectionHero } from '@/components/SectionHero'
import { ContextBack } from '@/components/ContextBack'
import { Icon } from '@/components/Icon'
import { ProfileOverview } from '@/components/ProfileOverview'
import { LevelProgress } from '@/components/LevelProgress'
import { Reveal, MotionPressable as Pressable } from '@/components/Motion'
import { LearnerAvatar } from '@/components/LearnerAvatar'
import { AccountTools } from '@/components/AccountTools'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { accountScoped } from '@/components/accountScoped'
import { useLearner } from '@/contexts/LearnerContext'
import { learnerApi } from '@/services/learner'
import { settleProfileData } from '@/services/profile-sync'

type Row = Record<string, any>
type Goal = { weekly_minutes: number; timezone: string; reminders_enabled: boolean; reminder_time: string | null; reminder_channel: string | null }
const INITIAL_GOAL: Goal = { weekly_minutes: 300, timezone: 'UTC', reminders_enabled: false, reminder_time: null, reminder_channel: null }
const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback
const rows = (value: unknown): Row[] => Array.isArray(value) ? value as Row[] : []

function ProfileScreen() {
  const { user, signOutCurrentUser, refreshSession } = useAuth()
  const account = useLearner()
  const { tab: initialTab } = useLocalSearchParams<{ tab?: string }>()
  const [tab, setTab] = useState<'overview' | 'achievements' | 'study'>(initialTab === 'achievements' || initialTab === 'study' ? initialTab : 'overview')
  const [editingName, setEditingName] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [credentialOpen, setCredentialOpen] = useState(false)
  const [goalLoaded, setGoalLoaded] = useState(false)
  const [certificatesLoaded, setCertificatesLoaded] = useState(false)
  const [name, setName] = useState('')
  const [confirmSignOut, setConfirmSignOut] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<Row | null>(null)
  const [certificates, setCertificates] = useState<Row[]>([])
  const [external, setExternal] = useState<Row[]>([])
  const [progress, setProgress] = useState<LearnerProgress | null>(null)
  const [dashboard, setDashboard] = useState<Row | null>(null)
  const [goal, setGoal] = useState<Goal>(INITIAL_GOAL)
  const [goalInput, setGoalInput] = useState(String(INITIAL_GOAL.weekly_minutes))
  const [credentialForm, setCredentialForm] = useState({ provider: '', credential_name: '', exam_code: '', earned_at: '', expires_at: '' })
  const [passwordForm, setPasswordForm] = useState({ current: '', next: '', confirm: '' })
  const [shares, setShares] = useState<Record<string, { id: string; url: string; expires_at: string | null }>>({})
  const [includeNameOnShare, setIncludeNameOnShare] = useState(false)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

    const load = useCallback(async (refresh = false) => {
      if (!user) return;
      refresh ? setRefreshing(true) : setLoading(true);
      setError('');
      try {
        const {
          values,
          errors
        } = await settleProfileData<[unknown, unknown, LearnerProgress, Row, Goal]>([getLearnerCertificates(user.learner_id), getExternalCertifications(user.learner_id), getProgress(user.learner_id), getLearnerDashboard(user.learner_id), getStudyGoal(user.learner_id)]);
        if (values[0] !== undefined) { setCertificates(rows(values[0])); setCertificatesLoaded(true); }
        if (values[1] !== undefined) setExternal(rows(values[1]));
        if (values[2] !== undefined) setProgress(values[2]);
        if (values[3] !== undefined) setDashboard(values[3]);
        if (values[4] !== undefined) {
          setGoal(values[4]); setGoalLoaded(true);
          setGoalInput(String(values[4].weekly_minutes));
        }
        if (errors.length) setError(errors.join(' '));
      } catch (reason) {
        setError(reason instanceof ApiError ? reason.message : 'Could not load your profile. Pull to refresh and try again.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    }, [user]);
    useEffect(() => {
      if (initialTab === 'wallet') router.replace('/wallet'); else if (initialTab === 'achievements' || initialTab === 'study') setTab(initialTab);
    }, [initialTab]);
    useFocusEffect(useCallback(() => {
      void load();
      return undefined;
    }, [load]));
    const saveGoal = async () => {
      if (!user) return;
      const minutes = Number(goalInput);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080) {
        setError('Weekly study target must be between 1 and 10,080 minutes.');
        return;
      }
      setWorking('goal');
      setError('');
      setMessage('');
      try {
        const next = {
          ...goal,
          weekly_minutes: minutes
        };
        await updateStudyGoal(user.learner_id, next);
        setGoal(await getStudyGoal(user.learner_id));
        setMessage('Weekly study target saved.');
      } catch (reason) {
        setError(reason instanceof ApiError ? reason.message : 'Could not save your study target.');
      } finally {
        setWorking('');
      }
    };
    const addCredential = async () => {
      if (!user) return;
      const values = Object.fromEntries(Object.entries(credentialForm).map(([key, value]) => [key, value.trim()]));
      if (!values.provider || !values.credential_name || !values.exam_code || !/^\d{4}-\d{2}-\d{2}$/.test(values.earned_at)) {
        setError('Complete the provider, credential name, exam code, and earned date (YYYY-MM-DD).');
        return;
      }
      const earnedTime = Date.parse(`${values.earned_at}T00:00:00Z`);
      if (!Number.isFinite(earnedTime) || new Date(earnedTime).toISOString().slice(0, 10) !== values.earned_at) {
        setError('Enter a real earned date in YYYY-MM-DD format.');
        return;
      }
      if (values.expires_at && (!/^\d{4}-\d{2}-\d{2}$/.test(values.expires_at) || !Number.isFinite(Date.parse(`${values.expires_at}T00:00:00Z`)))) {
        setError('Enter a valid expiry date in YYYY-MM-DD format, or leave it blank.');
        return;
      }
      setWorking('credential');
      setError('');
      setMessage('');
      try {
        await addExternalCertification(user.learner_id, {
          provider: values.provider,
          credential_name: values.credential_name,
          exam_code: values.exam_code,
          earned_at: values.earned_at,
          ...(values.expires_at ? {
            expires_at: values.expires_at
          } : {})
        });
        setCredentialForm({
          provider: '',
          credential_name: '',
          exam_code: '',
          earned_at: '',
          expires_at: ''
        });
        await load(true);
        setMessage('Certification added. It is recorded as unverified until reviewed.');
      } catch (reason) {
        setError(reason instanceof ApiError ? reason.message : 'Could not add this certification.');
      } finally {
        setWorking('');
      }
    };
    const removeCredential = (item: Row) => setRemoveTarget(item);
    const confirmRemove = async () => {
      if (!user || !removeTarget || working) return;
      const id = text(removeTarget.id);
      setWorking(`delete-${id}`);
      setError('');
      try {
        await deleteExternalCertification(user.learner_id, id);
        await load(true);
        setRemoveTarget(null);
        setMessage('Certification removed.');
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Could not remove this certification.');
      } finally {
        setWorking('');
      }
    };
    const saveName = async () => {
      if (!name.trim() || name.trim().length > 100 || working) {
        setError('Enter a name between 1 and 100 characters.');
        return;
      }
      setWorking('name');
      setError('');
      try {
        await learnerApi.updateName(name.trim());
        await Promise.all([account?.refresh(), refreshSession()]);
        setEditingName(false);
        setMessage('Name updated across your Cloud Learning account.');
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Could not update your name.');
      } finally {
        setWorking('');
      }
    };
    const updatePassword = async () => {
      if (passwordForm.current.length < 8 || passwordForm.next.length < 8 || passwordForm.next.length > 128) {
        setError('Passwords must be between 8 and 128 characters.');
        return;
      }
      if (passwordForm.next !== passwordForm.confirm) {
        setError('New password and confirmation do not match.');
        return;
      }
      setWorking('password');
      setError('');
      setMessage('');
      try {
        const result = await changePassword(passwordForm.current, passwordForm.next);
        setPasswordForm({
          current: '',
          next: '',
          confirm: ''
        });
        setMessage(`Password updated. ${result.revoked_sessions} other session(s) were revoked.`);
      } catch (reason) {
        setError(reason instanceof ApiError ? reason.message : 'Could not change your password.');
      } finally {
        setWorking('');
      }
    };
    const shareCertificate = async (certificate: Row) => {
      if (!user || !certificate.id || certificate.status === 'revoked') return;
      setWorking(`share-${text(certificate.id)}`);
      setError('');
      try {
        const share = await createCertificateShare(user.learner_id, text(certificate.id), includeNameOnShare);
        setShares(current => ({
          ...current,
          [text(certificate.id)]: share
        }));
        await Share.share({
          message: `${text(certificate.course_title)} certificate: ${share.page_url}`,
          url: share.page_url,
          title: 'Share Cloudpath certificate'
        });
        setMessage('A 30-day certificate share link was created. You can revoke it below.');
      } catch (reason) {
        setError(reason instanceof ApiError ? reason.message : 'Could not create the certificate share link.');
      } finally {
        setWorking('');
      }
    };
    const revokeShare = async (certificateId: string) => {
      if (!user || !shares[certificateId]) return;
      setWorking(`revoke-${certificateId}`);
      try {
        await revokeCertificateShare(user.learner_id, shares[certificateId].id);
        setShares(current => {
          const next = {
            ...current
          };
          delete next[certificateId];
          return next;
        });
        setMessage('Certificate share link revoked.');
      } catch (reason) {
        setError(reason instanceof ApiError ? reason.message : 'Could not revoke this share link.');
      } finally {
        setWorking('');
      }
    };
    const exportPdf = async (certificate: Row) => {
      if (!user || !certificate.id) return;
      setWorking(`pdf-${text(certificate.id)}`);
      setError('');
      setMessage('');
      try {
        await exportCertificatePdf(user.learner_id, text(certificate.id));
        setMessage('Certificate opened in the system share sheet. Choose Save to Files or another destination.');
      } catch (reason) {
        setError(reason instanceof ApiError ? reason.message : 'Could not export this certificate.');
      } finally {
        setWorking('');
      }
    };
  if (!user) return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.content}><ContextBack label="Learn" to="/learn"/><SectionHero title="Your learning, together" subtitle="One account for your courses, progress, certificates and learning community." icon="user"/><View style={styles.card}><Text style={styles.cardTitle}>Make every lesson count</Text><Text style={styles.body}>Sign in with the same Cloud Learning account you use on the web.</Text><Pressable accessibilityRole="button" onPress={() => router.push('/login')} style={styles.primary}><Text style={styles.primaryText}>Sign in</Text></Pressable><Pressable accessibilityRole="button" onPress={() => router.push('/login?mode=signup')} style={styles.secondary}><Text style={styles.secondaryText}>Create a free account</Text></Pressable></View></ScrollView></SafeAreaView>

  const mastered = progress ? Object.values(progress.topic_status).filter(status => status === 'mastered').length : undefined
  const streak = dashboard?.weekly_streak ? Number(dashboard.weekly_streak.current_streak_days) : undefined

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}><View style={styles.pageHeader}><Text style={styles.pageTitle}>My profile</Text><Pressable accessibilityRole="button" accessibilityLabel="Account settings" onPress={() => setTab('study')} style={styles.settingsButton}><Icon name="settings" color="#6382A0" size={21}/></Pressable></View>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} tintColor="#2E95DF" />} keyboardShouldPersistTaps="handled">
          <Reveal style={styles.identityCard}>
            <View style={styles.identityRow}>
              <View style={styles.profileAvatar}><LearnerAvatar profileKey={account?.profile?.profile_key} name={account?.profile?.display_name || user.display_name || user.email} size={64}/></View>
              <View style={styles.identityCopy}><Text style={styles.heading}>{account?.profile?.display_name || user.display_name || user.email.split('@')[0]}</Text><Text style={styles.subheading}>{user.email}</Text>{account?.wallet?.level ? <View style={styles.levelPill}><Icon name="trophy" size={12} color="#A17A39"/><Text style={styles.levelPillText}>{account.wallet.level.number ? `Level ${account.wallet.level.number} · ` : ''}{account.wallet.level.name}</Text></View> : null}</View>
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Edit name" onPress={() => { setName(account?.profile?.display_name || user.display_name || ''); setEditingName(value => !value) }} style={styles.editName}><Text style={styles.secondaryText}>{editingName ? 'Close name editor' : 'Edit name'}</Text><Text style={styles.editArrow}>›</Text></Pressable>
            {editingName ? <View style={styles.nameEditor}><Text style={styles.body}>How should we address you?</Text><TextInput accessibilityLabel="Display name" value={name} onChangeText={setName} maxLength={100} style={styles.input}/><View style={styles.row}><Pressable accessibilityRole="button" disabled={Boolean(working)} onPress={() => void saveName()} style={styles.secondary}><Text style={styles.secondaryText}>{working === 'name' ? 'Saving…' : 'Save name'}</Text></Pressable><Pressable accessibilityRole="button" onPress={() => setEditingName(false)} style={styles.secondary}><Text style={styles.secondaryText}>Cancel</Text></Pressable></View></View> : null}
          </Reveal>
          {loading ? <View style={styles.inlineLoading}><ActivityIndicator color="#2E95DF" /><Text style={styles.body}>Loading profile…</Text></View> : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          {message ? <Text accessibilityRole="alert" style={styles.message}>{message}</Text> : null}

          <View accessibilityRole="tablist" style={styles.profileTabs}>{(['overview', 'achievements', 'study'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityState={{ selected: tab === value }} aria-selected={tab === value} onPress={() => setTab(value)} style={[styles.profileTab, tab === value && styles.profileTabSelected]}><Text style={[styles.profileTabText, tab === value && { color: '#2588C9' }]}>{value === 'overview' ? 'Overview' : value === 'achievements' ? 'Achievements' : 'Settings'}</Text></Pressable>)}</View>
          <Reveal replayKey={tab} testID="profile-section-motion">
          {tab === 'overview' ? <>
            <ProfileOverview earned={account?.wallet?.xp?.earned ?? account?.wallet?.earned} mastered={mastered} streak={streak} certificates={certificatesLoaded ? certificates.length : undefined} weeklyMinutes={goalLoaded ? goal.weekly_minutes : undefined} activity={dashboard?.recent_activity ?? []} onGoal={() => setTab('study')} onCertificates={() => setTab('achievements')}/>
            <View style={{ marginTop: 18 }}><LevelProgress wallet={account?.wallet} onRewards={() => router.push('/wallet')}/></View>
            <Text style={styles.section}>Your account</Text>
            <AccountTools followers={account?.profile?.followers_count} following={account?.profile?.following_count}/>
          </> : null}
          {tab === 'achievements' ? <>
          <Text style={styles.tabHeading}>Your hard work, recognised</Text><Text style={styles.tabDescription}>Course certificates and the credentials you earn along the way.</Text>
          <Text style={styles.section}>Course certificates</Text>
          {certificates.map((item, index) => <View key={text(item.id, String(index))} style={styles.card}>
            <Text style={styles.cardTitle}>{text(item.course_title, 'Course certificate')}</Text>
            <Text style={styles.body}>{text(item.provider_name)} · {text(item.validity_status, text(item.status))}</Text>
            <Text style={styles.detail}>Certificate {text(item.certificate_number)} · {Number(item.score_percentage ?? 0)}%</Text>
            {item.status === 'revoked' ? <Text style={styles.error}>This certificate has been revoked.</Text> : <Text style={styles.detail}>Issued {text(item.issued_at).slice(0, 10)} · Expires {text(item.expires_at).slice(0, 10)}</Text>}
            {item.status !== 'revoked' ? <Pressable accessibilityRole="button" disabled={working === `pdf-${text(item.id)}`} onPress={() => void exportPdf(item)} style={styles.secondary}><Text style={styles.secondaryText}>{working === `pdf-${text(item.id)}` ? 'Preparing PDF…' : 'Export certificate PDF'}</Text></Pressable> : null}
            {item.status !== 'revoked' ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: includeNameOnShare }} onPress={() => setIncludeNameOnShare(value => !value)} style={styles.shareNameToggle}><View style={[styles.checkbox, includeNameOnShare && styles.checkboxChecked]}><Text style={styles.checkboxMark}>{includeNameOnShare ? '✓' : ''}</Text></View><Text style={styles.detail}>Include my name in the public link</Text></Pressable> : null}
            {item.status !== 'revoked' ? shares[text(item.id)] ? <View><Text style={styles.detail}>Share link expires {text(shares[text(item.id)].expires_at).slice(0, 10)}.</Text><Pressable accessibilityRole="button" disabled={working === `revoke-${text(item.id)}`} onPress={() => void revokeShare(text(item.id))} style={styles.secondary}><Text style={styles.secondaryText}>Revoke share link</Text></Pressable></View> : <Pressable accessibilityRole="button" disabled={working === `share-${text(item.id)}`} onPress={() => void shareCertificate(item)} style={styles.secondary}><Text style={styles.secondaryText}>{working === `share-${text(item.id)}` ? 'Preparing…' : 'Share certificate'}</Text></Pressable> : null}
          </View>)}
          {certificatesLoaded && certificates.length === 0 ? <View style={styles.achievementEmpty}><View style={styles.achievementIcon}><Icon name="trophy" color="#B1914C" size={30}/></View><Text style={styles.emptyTitle}>Your next milestone is ahead</Text><Text style={styles.emptyCopy}>Complete a course to earn your first certificate. It will be saved right here.</Text></View> : null}

          <Text style={styles.section}>Vendor certifications</Text>
          {external.map((item, index) => <View key={text(item.id, String(index))} style={styles.card}>
            <View style={styles.row}><Text style={styles.cardTitle}>{text(item.credential_name)}</Text><Pressable accessibilityRole="button" disabled={working === `delete-${text(item.id)}`} onPress={() => removeCredential(item)}><Text style={styles.remove}>Remove</Text></Pressable></View>
            <Text style={styles.body}>{text(item.provider)} · {text(item.exam_code)}</Text>
            <Text style={styles.detail}>Earned {text(item.earned_at).slice(0, 10)}{item.expires_at ? ` · Expires ${text(item.expires_at).slice(0, 10)}` : ''}</Text>
            <Text style={styles.status}>Verification: {text(item.verification_status, 'unverified')}</Text>
          </View>)}
          {!loading && external.length === 0 ? <Text style={styles.empty}>Add a certification you earned outside Cloudpath. It will be marked unverified.</Text> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Add a vendor certification" aria-expanded={credentialOpen} onPress={() => setCredentialOpen(value => !value)} style={styles.disclosure}><Text style={styles.secondaryText}>{credentialOpen ? 'Close certification form' : 'Add a vendor certification'}</Text><Text style={styles.editArrow}>{credentialOpen ? '−' : '+'}</Text></Pressable>
          {credentialOpen ? <View style={styles.card}>
            <Text style={styles.cardTitle}>Certification details</Text>
            <TextInput placeholder="Provider (for example, AWS)" value={credentialForm.provider} onChangeText={provider => setCredentialForm(value => ({ ...value, provider }))} style={styles.input} maxLength={120} />
            <TextInput placeholder="Credential name" value={credentialForm.credential_name} onChangeText={credential_name => setCredentialForm(value => ({ ...value, credential_name }))} style={styles.input} maxLength={250} />
            <TextInput placeholder="Exam code" value={credentialForm.exam_code} onChangeText={exam_code => setCredentialForm(value => ({ ...value, exam_code }))} style={styles.input} maxLength={120} />
            <TextInput placeholder="Earned date · YYYY-MM-DD" value={credentialForm.earned_at} onChangeText={earned_at => setCredentialForm(value => ({ ...value, earned_at }))} style={styles.input} maxLength={10} />
            <TextInput placeholder="Expiry date · optional YYYY-MM-DD" value={credentialForm.expires_at} onChangeText={expires_at => setCredentialForm(value => ({ ...value, expires_at }))} style={styles.input} maxLength={10} />
            <Pressable accessibilityRole="button" disabled={working === 'credential'} onPress={() => void addCredential()} style={styles.secondary}><Text style={styles.secondaryText}>{working === 'credential' ? 'Saving…' : 'Add certification'}</Text></Pressable>
          </View> : null}

          </> : null}
          {tab === 'study' ? <>
          <Text style={styles.tabHeading}>Make learning work for you</Text><Text style={styles.tabDescription}>Manage your study goal and keep your account secure.</Text>
          <Text style={styles.section}>Weekly study goal</Text>
          <View style={styles.card}>
            <Text style={styles.body}>Set a weekly target in minutes.</Text>
            <TextInput accessibilityLabel="Weekly target minutes" keyboardType="number-pad" value={goalInput} onChangeText={setGoalInput} style={styles.input} maxLength={5} />
            <Pressable accessibilityRole="button" disabled={working === 'goal'} onPress={() => void saveGoal()} style={styles.secondary}><Text style={styles.secondaryText}>{working === 'goal' ? 'Saving…' : 'Save weekly goal'}</Text></Pressable>
          </View>

          <Text style={styles.section}>Account security</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Change password" aria-expanded={passwordOpen} onPress={() => setPasswordOpen(value => !value)} style={styles.disclosure}><View><Text style={styles.cardTitle}>Change password</Text><Text style={styles.detail}>Manage your sign-in security</Text></View><Text style={styles.editArrow}>{passwordOpen ? '−' : '+'}</Text></Pressable>
          {passwordOpen ? <View style={styles.card}>
            <TextInput placeholder="Current password" secureTextEntry value={passwordForm.current} onChangeText={current => setPasswordForm(value => ({ ...value, current }))} style={styles.input} maxLength={128} />
            <TextInput placeholder="New password" secureTextEntry value={passwordForm.next} onChangeText={next => setPasswordForm(value => ({ ...value, next }))} style={styles.input} maxLength={128} />
            <TextInput placeholder="Confirm new password" secureTextEntry value={passwordForm.confirm} onChangeText={confirm => setPasswordForm(value => ({ ...value, confirm }))} style={styles.input} maxLength={128} />
            <Pressable accessibilityRole="button" disabled={working === 'password'} onPress={() => void updatePassword()} style={styles.secondary}><Text style={styles.secondaryText}>{working === 'password' ? 'Updating…' : 'Update password'}</Text></Pressable>
            <Text style={styles.note}>Changing your password revokes other active sessions. It does not sign out this device.</Text>
          </View> : null}
          </> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={() => setConfirmSignOut(true)} style={styles.signOut}><Text style={styles.signOutText}>Sign out</Text><Text style={styles.signOutDetail}>Your progress stays saved</Text></Pressable>
          </Reveal>
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmDialog visible={confirmSignOut} title="Sign out of Cloud Learning?" message="Your saved progress stays in your account." danger cancelLabel="Stay signed in" working={working === 'signout'} onCancel={() => setConfirmSignOut(false)} onConfirm={() => { setWorking('signout'); void signOutCurrentUser().then(() => router.replace('/learn')).catch(reason => { setError(reason instanceof Error ? reason.message : 'Could not revoke the server session.'); setConfirmSignOut(false) }).finally(() => setWorking('')) }} confirmLabel="Sign out"/>
      <ConfirmDialog visible={Boolean(removeTarget)} title="Remove certification?" message="This removes the self-reported record from your profile." working={Boolean(working)} onCancel={() => setRemoveTarget(null)} onConfirm={() => void confirmRemove()} confirmLabel="Remove certification"/>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  pageHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 64, paddingHorizontal: 22, backgroundColor: '#F7F9FC' }, pageTitle: { color: '#202A3D', fontSize: 23, fontWeight: '700', letterSpacing: -.4 }, settingsButton: { width: 44, height: 44, borderRadius: 15, borderWidth: 1, borderColor: '#E2EAF4', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }, identityRow: { flexDirection: 'row', alignItems: 'center', gap: 14 }, identityCopy: { flex: 1, minWidth: 0 }, profileAvatar: { width: 70, height: 70, borderWidth: 3, borderColor: '#EBEFFA', borderRadius: 35, alignItems: 'center', justifyContent: 'center' }, levelPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, backgroundColor: '#FFF7E8', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, marginTop: 8 }, levelPillText: { color: '#92743D', fontSize: 10, fontWeight: '600' }, editName: { minHeight: 44, borderTopWidth: 1, borderColor: '#EEF2F7', marginTop: 16, paddingTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, editArrow: { fontSize: 22, color: '#8BA2BA' }, nameEditor: { paddingTop: 10 }, tabHeading: { color: '#25374E', fontSize: 20, lineHeight: 27, fontWeight: '700', marginTop: 4 }, tabDescription: { color: '#7C8A9D', fontSize: 12, lineHeight: 20, marginTop: 5 }, achievementEmpty: { alignItems: 'center', borderWidth: 1, borderColor: '#E2EAF4', backgroundColor: '#FFFFFF', padding: 25, borderRadius: 20 }, achievementIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#FBF3DF', justifyContent: 'center', alignItems: 'center', marginBottom: 15 }, emptyTitle: { fontSize: 16, fontWeight: '700', color: '#34485E', textAlign: 'center' }, emptyCopy: { fontSize: 12, lineHeight: 20, color: '#7F8DA0', textAlign: 'center', marginTop: 8 }, disclosure: { minHeight: 64, padding: 16, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2EAF4', borderRadius: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }, signOutDetail: { color: '#9C9697', fontSize: 10, marginTop: 4 },
  identityActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 6 }, signOutLink: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', marginTop: 10 },
  profileTabs: { flexDirection: 'row', padding: 4, marginVertical: 18, backgroundColor: '#EDF2F8', borderRadius: 14, gap: 2 }, profileTab: { flex: 1, minHeight: 42, paddingHorizontal: 2, paddingVertical: 9, alignItems: 'center', justifyContent: 'center', borderRadius: 11 }, profileTabSelected: { backgroundColor: '#FFFFFF' }, profileTabText: { color: '#8896AA', fontSize: 12, lineHeight: 16, fontWeight: '600', textAlign: 'center' },
  identityCard: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2EAF4', borderRadius: 22, padding: 18, marginTop: 8 }, cover: { height: 92, justifyContent: 'flex-start', padding: 17 }, club: { color: '#FFFFFF', fontSize: 9, fontWeight: '800', letterSpacing: 1.1, borderWidth: 1, borderColor: '#FFFFFF40', borderRadius: 7, padding: 9, alignSelf: 'flex-start' }, identityBody: { padding: 20, paddingTop: 44 }, avatar: { position: 'absolute', top: -40, left: 20, width: 78, height: 78, borderRadius: 40, backgroundColor: '#E8E6FF', borderWidth: 4, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  safe: { flex: 1, backgroundColor: '#F7F9FC' },
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 42, width: '100%', maxWidth: 760, alignSelf: 'center' },
  back: { paddingVertical: 11, marginBottom: 13 },
  backText: { color: '#2E95DF', fontWeight: '800', fontSize: 14 },
  eyebrow: { color: '#2E95DF', fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  heading: { color: '#202A3D', fontSize: 20, lineHeight: 27, fontWeight: '700', letterSpacing: -.3 },
  subheading: { color: '#7A8A9D', fontSize: 11, lineHeight: 18, marginTop: 3 },
  stats: { flexDirection: 'row', backgroundColor: 'white', borderWidth: 1, borderColor: '#E2E4EC', borderRadius: 20, paddingVertical: 18, paddingHorizontal: 10, marginTop: 16 },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { color: '#1D1B2F', fontSize: 21, fontWeight: '700' },
  statLabel: { color: '#8A97A9', fontSize: 8, fontWeight: '600', letterSpacing: 0.3, textAlign: 'center', marginTop: 5 },
  section: { color: '#1D1B2F', fontSize: 19, fontWeight: '700', marginTop: 25, marginBottom: 10 },
  card: { backgroundColor: 'white', borderWidth: 1, borderColor: '#E2E4EC', borderRadius: 17, padding: 16, marginBottom: 9 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  cardTitle: { color: '#1D1B2F', fontSize: 14, fontWeight: '700', flexShrink: 1 },
  body: { color: '#6D7D92', fontSize: 12, lineHeight: 18, marginTop: 5 },
  detail: { color: '#8996A8', fontSize: 11, lineHeight: 17, marginTop: 5 },
  status: { color: '#8B681A', fontSize: 11, fontWeight: '800', marginTop: 7 },
  empty: { color: '#7C899C', fontSize: 12, lineHeight: 18, marginBottom: 10 },
  input: { color: '#1D1B2F', backgroundColor: '#FAFBFD', borderColor: '#E1E7EF', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 13, marginTop: 10 },
  secondary: { alignSelf: 'flex-start', backgroundColor: '#E8EEF8', paddingHorizontal: 14, paddingVertical: 11, borderRadius: 12, marginTop: 12 },
  secondaryText: { color: '#2E95DF', fontWeight: '700', fontSize: 12 },
  remove: { color: '#B13D3D', fontSize: 11, fontWeight: '800' },
  shareNameToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 },
  checkbox: { width: 18, height: 18, borderWidth: 1.3, borderColor: '#A5B0BF', borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  checkboxChecked: { backgroundColor: '#2E95DF', borderColor: '#2E95DF' },
  checkboxMark: { color: 'white', fontWeight: '700', fontSize: 10 },
  note: { color: '#8A97A9', fontSize: 10, lineHeight: 15, marginTop: 8 },
  error: { color: '#B13D3D', backgroundColor: '#FFF0EF', padding: 11, borderRadius: 12, fontSize: 12, lineHeight: 18, marginTop: 12 },
  message: { color: '#168B78', backgroundColor: '#EAF8F0', padding: 11, borderRadius: 12, fontSize: 12, lineHeight: 18, marginTop: 12 },
  inlineLoading: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 14 },
  signOut: { alignItems: 'center', justifyContent: 'center', minHeight: 62, borderTopWidth: 1, borderColor: '#E4EAF1', padding: 14, marginTop: 18 },
  signOutText: { color: '#B13D3D', fontWeight: '700', fontSize: 14 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  primary: { backgroundColor: '#2E95DF', paddingHorizontal: 20, paddingVertical: 13, borderRadius: 13, marginTop: 16 },
  primaryText: { color: 'white', fontWeight: '700' },
})

export default accountScoped(ProfileScreen)
