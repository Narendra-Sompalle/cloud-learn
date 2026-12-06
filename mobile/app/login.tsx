import { MotionPressable as Pressable } from '@/components/Motion'
import { useRef, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CloudLearningMark } from '@/components/CloudLearningMark'
import { Icon } from '@/components/Icon'
import { useAuth } from '@/contexts/AuthContext'
import { ApiError, TERMS_VERSION } from '@/services/api'

export default function LoginScreen() {
  const { signInWithPassword, signUpWithPassword } = useAuth()
  const { mode } = useLocalSearchParams<{ mode?: string }>()
  const inFlight = useRef(false)
  const [creating, setCreating] = useState(mode === 'signup')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const submit = async () => {
    if (inFlight.current) return
    setError('')
    setNotice('')
    const normalizedEmail = email.trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) { setError('Enter a valid email address.'); return }
    if (password.length < 8 || password.length > 128) { setError('Password must be between 8 and 128 characters.'); return }
    if (creating && (displayName.trim().length < 1 || displayName.trim().length > 100)) { setError('Enter a name up to 100 characters.'); return }
    if (creating && password !== confirmPassword) { setError('Passwords do not match.'); return }
    if (creating && !acceptedTerms) { setError('Accept the current Terms and Conditions to create an account.'); return }
    inFlight.current = true
    setWorking(true)
    try {
      if (creating) await signUpWithPassword(normalizedEmail, password, displayName, acceptedTerms)
      else await signInWithPassword(normalizedEmail, password)
      if (router.canGoBack()) router.back()
      else router.replace('/learn')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not complete sign-in. Check your connection and try again.')
    } finally {
      inFlight.current = false
      setWorking(false)
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.panel}>
          <Pressable accessibilityRole="button" accessibilityLabel="Back to learning" disabled={working} onPress={() => router.canGoBack() ? router.back() : router.replace('/learn')} style={styles.authBack}><Text style={styles.authBackText}>‹  Back</Text></Pressable>
          <View style={styles.accountIcon}><CloudLearningMark size={42}/></View>
          <Text style={styles.eyebrow}>{creating ? 'CREATE YOUR FREE ACCOUNT' : 'WELCOME BACK'}</Text>
          <Text style={styles.title}>{creating ? 'Start learning today' : 'Continue your learning'}</Text>
          <Text style={styles.subtitle}>{creating ? 'Create an account to start courses and save your progress.' : 'Sign in to continue your courses and track your progress.'}</Text>
          <View style={styles.tabs}>
            <Pressable accessibilityRole="tab" accessibilityState={{ selected: !creating }} disabled={working} onPress={() => { setCreating(false); setError('') }} style={[styles.tab, !creating && styles.tabSelected]}><Text style={[styles.tabText, !creating && styles.tabTextSelected]}>Sign in</Text></Pressable>
            <Pressable accessibilityRole="tab" accessibilityState={{ selected: creating }} disabled={working} onPress={() => { setCreating(true); setError('') }} style={[styles.tab, creating && styles.tabSelected]}><Text style={[styles.tabText, creating && styles.tabTextSelected]}>Create account</Text></Pressable>
          </View>
          {creating ? <><Text style={styles.label}>Full name</Text><TextInput accessibilityLabel="Full name" autoCapitalize="words" autoComplete="name" value={displayName} onChangeText={setDisplayName} placeholder="Your name" placeholderTextColor="#788398" style={styles.input} maxLength={100} editable={!working} /></> : null}
          <Text style={styles.label}>Email</Text>
          <TextInput accessibilityLabel="Email" autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor="#788398" style={styles.input} maxLength={320} editable={!working} />
          <Text style={styles.label}>Password</Text>
          <View style={styles.passwordRow}><TextInput accessibilityLabel="Password" autoCapitalize="none" autoComplete={creating ? 'new-password' : 'current-password'} textContentType={creating ? 'newPassword' : 'password'} secureTextEntry={!showPassword} value={password} onChangeText={setPassword} placeholder={creating ? 'At least 8 characters' : 'Your password'} placeholderTextColor="#788398" style={styles.passwordInput} maxLength={128} editable={!working} onSubmitEditing={() => void submit()} /><Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'} onPress={() => setShowPassword(value => !value)} style={styles.eye}><Icon name={showPassword ? "eyeOff" : "eye"} size={20}/></Pressable></View>
          {creating ? <><Text style={styles.label}>Confirm password</Text><View style={styles.passwordRow}><TextInput accessibilityLabel="Confirm password" autoCapitalize="none" secureTextEntry={!showConfirm} value={confirmPassword} onChangeText={setConfirmPassword} placeholder="Enter your password again" placeholderTextColor="#788398" style={styles.passwordInput} maxLength={128} editable={!working} /><Pressable accessibilityRole="button" accessibilityLabel={showConfirm ? 'Hide confirm password' : 'Show confirm password'} onPress={() => setShowConfirm(value => !value)} style={styles.eye}><Icon name={showConfirm ? "eyeOff" : "eye"} size={20}/></Pressable></View></> : null}
          {creating ? <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: acceptedTerms }} disabled={working} onPress={() => setAcceptedTerms(value => !value)} style={styles.termsRow}>
            <View style={[styles.checkbox, acceptedTerms && styles.checkboxSelected]}>{acceptedTerms ? <Text style={styles.checkmark}>✓</Text> : null}</View>
            <Text style={styles.termsText}>I agree to the current Terms and Conditions.</Text>
          </Pressable> : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          {notice ? <Text accessibilityRole="alert" style={styles.notice}>{notice}</Text> : null}

          <Pressable accessibilityRole="button" disabled={working} onPress={() => void submit()} style={({ pressed }) => [styles.submit, (pressed || working) && styles.submitPressed]}>
            {working ? <ActivityIndicator color="white" /> : <Text style={styles.submitText}>{creating ? 'Create account' : 'Sign in'}</Text>}
          </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  authBack: { minHeight: 44, justifyContent: 'center', marginBottom: 12 }, authBackText: { color: '#59758F', fontSize: 14, fontWeight: '600' },
  panel: { width: '100%', maxWidth: 500, alignSelf: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E4EC', borderRadius: 26, padding: 22, paddingTop: 12 },
  accountIcon: { width: 46, height: 46, borderRadius: 14, backgroundColor: '#E8EEF8', alignItems: 'center', justifyContent: 'center' }, accountIconText: { fontSize: 29, color: '#1D1B2F' },
  tabs: { flexDirection: 'row', backgroundColor: '#EFF2F8', borderRadius: 11, padding: 4, marginBottom: 15, borderWidth: 1, borderColor: '#E2E4EC' }, tab: { flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 8 }, tabSelected: { backgroundColor: '#FFFFFF' }, tabText: { color: '#788398', fontSize: 12, fontWeight: '700' }, tabTextSelected: { color: '#2E95DF' },
  label: { color: '#788398', fontSize: 12, fontWeight: '700', marginBottom: 6 }, passwordRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#E2E4EC', borderRadius: 11, marginBottom: 13 }, passwordInput: { flex: 1, minWidth: 0, paddingHorizontal: 15, paddingVertical: 14, color: '#1D1B2F', fontSize: 14 }, eye: { padding: 12, minHeight: 46, justifyContent: 'center' }, eyeText: { color: '#788398', fontSize: 11, fontWeight: '700' },
  safe: { flex: 1, backgroundColor: '#F7F9FC' },
  flex: { flex: 1 },
  content: { paddingHorizontal: 15, paddingTop: 24, paddingBottom: 34, flexGrow: 1, justifyContent: 'center' },
  close: { position: 'absolute', right: 10, top: 10, width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: '#E2E4EC', zIndex: 1 },
  closeText: { color: '#171722', fontSize: 28 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 18 },
  eyebrow: { color: '#788398', fontWeight: '700', letterSpacing: 1.5, fontSize: 10, marginTop: 22 },
  title: { color: '#1D1B2F', fontSize: 28, lineHeight: 34, fontWeight: '700', marginTop: 8 },
  subtitle: { color: '#788398', fontSize: 14, lineHeight: 21, marginTop: 8, marginBottom: 24 },
  input: { backgroundColor: 'white', borderColor: '#E2E4EC', borderWidth: 1, borderRadius: 11, paddingHorizontal: 15, paddingVertical: 14, color: '#1D1B2F', fontSize: 15, marginBottom: 11 },
  termsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, marginBottom: 8 },
  checkbox: { width: 22, height: 22, borderColor: '#A8B4C4', borderWidth: 1.5, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  checkboxSelected: { backgroundColor: '#2E95DF', borderColor: '#2E95DF' },
  checkmark: { color: 'white', fontWeight: '700', fontSize: 14 },
  termsText: { flex: 1, color: '#788398', fontSize: 12, lineHeight: 18 },
  error: { color: '#B13D3D', fontSize: 13, lineHeight: 19, marginVertical: 7 },
  notice: { color: '#168B78', fontSize: 13, lineHeight: 19, marginVertical: 7 },
  submit: { minHeight: 50, backgroundColor: '#2E95DF', alignItems: 'center', justifyContent: 'center', borderRadius: 15, marginTop: 8 },
  submitPressed: { opacity: 0.78 },
  submitText: { color: 'white', fontSize: 15, fontWeight: '700' },
  switch: { alignItems: 'center', paddingVertical: 17 },
  switchText: { color: '#788398', fontSize: 13 },
  switchAction: { color: '#2E95DF', fontWeight: '700' },
  footnote: { color: '#91A0B2', fontSize: 11, textAlign: 'center', lineHeight: 16, marginTop: 12 },
})
