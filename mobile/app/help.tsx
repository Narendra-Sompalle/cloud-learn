import { MotionPressable as Pressable } from '@/components/Motion'
import { accountScoped } from '@/components/accountScoped'
import { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth } from '@/contexts/AuthContext'
import { ApiError, createSupportTicket, getHelpArticles, getSupportTickets, type SupportTicket } from '@/services/api'

type Article = Record<string, unknown>
const categories = ['account', 'billing', 'course', 'technical', 'privacy', 'copyright', 'other']
const stringValue = (value: unknown) => typeof value === 'string' ? value : ''

function HelpScreen() {
  const { user } = useAuth()
  const [query, setQuery] = useState('')
  const [articles, setArticles] = useState<Article[]>([])
  const [tickets, setTickets] = useState<SupportTicket[]>([])
  const [category, setCategory] = useState('technical')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const load = useCallback(async (refresh = false, search = query) => {
    refresh ? setRefreshing(true) : setLoading(true)
    setError('')
    try {
      const [help, support] = await Promise.all([
        getHelpArticles(search),
        user ? getSupportTickets(user.learner_id) : Promise.resolve([]),
      ])
      setArticles(help); setTickets(support)
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : 'Could not load help and support.') }
    finally { setLoading(false); setRefreshing(false) }
  }, [query, user])
  useEffect(() => { void load() }, [load])

  const search = async () => { setLoading(true); await load(false, query.trim()) }

  const submit = async () => {
    if (!user) { setError('Sign in before contacting support.'); return }
    const cleanSubject = subject.trim(), cleanMessage = message.trim()
    if (!categories.includes(category)) { setError('Choose a supported support category.'); return }
    if (!cleanSubject || cleanSubject.length > 200) { setError('Subject is required and must be 200 characters or fewer.'); return }
    if (!cleanMessage || cleanMessage.length > 10000) { setError('Message is required and must be 10,000 characters or fewer.'); return }
    setWorking(true); setError(''); setNotice('')
    try {
      const ticket = await createSupportTicket(user.learner_id, { category, subject: cleanSubject, message: cleanMessage })
      setSubject(''); setMessage(''); setNotice(`Support request submitted · ${ticket.status}`); await load(true)
    } catch (reason) { setError(reason instanceof ApiError ? reason.message : 'Could not submit your support request.') }
    finally { setWorking(false) }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void load(true)} />} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.back()} style={styles.back}><Text style={styles.backText}>‹  Profile</Text></Pressable>
          <Text style={styles.eyebrow}>HELP CENTER</Text><Text style={styles.heading}>How can we help?</Text>
          <View style={styles.searchRow}><TextInput accessibilityLabel="Search help articles" placeholder="Search published help articles" value={query} onChangeText={setQuery} style={styles.search} returnKeyType="search" onSubmitEditing={() => void search()} /><Pressable onPress={() => void search()} style={styles.searchButton}><Text style={styles.searchButtonText}>Search</Text></Pressable></View>
          {loading ? <View style={styles.loading}><ActivityIndicator color="#2E95DF" /><Text style={styles.muted}>Loading help…</Text></View> : null}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
          <Text style={styles.section}>Help articles</Text>
          {articles.map((article, index) => <View key={stringValue(article.id) || String(index)} style={styles.card}><Text style={styles.cardTitle}>{stringValue(article.title) || 'Help article'}</Text><Text style={styles.body}>{stringValue(article.summary) || stringValue(article.body)}</Text></View>)}
          {!loading && !articles.length ? <Text style={styles.muted}>No published help articles match this search.</Text> : null}
          <Text style={styles.section}>Contact support</Text>
          {user ? <View style={styles.card}>
            <Text style={styles.body}>Support requests are saved to your account. Do not include passwords or payment card details.</Text>
            <Text style={styles.fieldLabel}>Category</Text><View style={styles.categories}>{categories.map(item => <Pressable key={item} onPress={() => setCategory(item)} style={[styles.category, category === item && styles.categorySelected]}><Text style={[styles.categoryText, category === item && styles.categorySelectedText]}>{item}</Text></Pressable>)}</View>
            {category === 'privacy' ? <Text style={styles.note}>Describe your privacy question or request. Do not include account passwords.</Text> : null}
            {category === 'copyright' ? <Text style={styles.note}>Identify the work and Cloudpath material, explain your authority to report it, and include a good-faith statement.</Text> : null}
            <TextInput accessibilityLabel="Support subject" placeholder="Subject" value={subject} onChangeText={setSubject} style={styles.input} maxLength={200} />
            <TextInput accessibilityLabel="Support message" placeholder="Describe the issue or request" value={message} onChangeText={setMessage} style={[styles.input, styles.multiline]} multiline textAlignVertical="top" maxLength={10000} />
            <Text style={styles.note}>{message.length} / 10,000 characters</Text>
            <Pressable accessibilityRole="button" disabled={working} onPress={() => void submit()} style={styles.primary}>{working ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Submit request</Text>}</Pressable>
          </View> : <Pressable onPress={() => router.push('/login')} style={styles.signIn}><Text style={styles.signInText}>Sign in to contact support</Text></Pressable>}
          {tickets.length ? <><Text style={styles.section}>Your requests</Text>{tickets.map(ticket => <View key={ticket.id} style={styles.card}><View style={styles.ticketHead}><Text style={styles.cardTitle}>{ticket.subject}</Text><Text style={styles.status}>{ticket.status}</Text></View><Text style={styles.note}>{ticket.category} · {new Date(ticket.created_at).toLocaleDateString()}</Text><Text style={styles.body}>{ticket.message}</Text>{ticket.replies.map(reply => <View key={reply.id} style={styles.reply}><Text style={styles.replyLabel}>SUPPORT REPLY</Text><Text style={styles.body}>{reply.body}</Text></View>)}</View>)}</> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F9FC' }, flex: { flex: 1 }, content: { paddingHorizontal: 20, paddingBottom: 38 },
  back: { paddingVertical: 11, marginBottom: 13 }, backText: { color: '#2E95DF', fontSize: 14, fontWeight: '800' },
  eyebrow: { color: '#2E95DF', fontSize: 10, fontWeight: '700', letterSpacing: 1.1 }, heading: { color: '#1D1B2F', fontSize: 25, fontWeight: '700', marginTop: 6 },
  searchRow: { flexDirection: 'row', gap: 8, marginTop: 16 }, search: { flex: 1, color: '#1D1B2F', backgroundColor: 'white', borderColor: '#E2E4EC', borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11, fontSize: 12 },
  searchButton: { backgroundColor: '#E8EEF8', borderRadius: 12, justifyContent: 'center', paddingHorizontal: 13 }, searchButtonText: { color: '#2E95DF', fontWeight: '700', fontSize: 12 },
  section: { color: '#1D1B2F', fontSize: 18, fontWeight: '700', marginTop: 22, marginBottom: 9 }, card: { backgroundColor: 'white', borderColor: '#E2E4EC', borderWidth: 1, borderRadius: 15, padding: 14, marginBottom: 9 },
  cardTitle: { color: '#1D1B2F', fontSize: 13, fontWeight: '700', flexShrink: 1 }, body: { color: '#788398', fontSize: 12, lineHeight: 18, marginTop: 6 }, muted: { color: '#8190A4', fontSize: 11, lineHeight: 17 },
  fieldLabel: { color: '#556981', fontWeight: '800', fontSize: 11, marginTop: 13 }, categories: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 }, category: { backgroundColor: '#F1F4F8', borderRadius: 9, paddingHorizontal: 9, paddingVertical: 7 }, categorySelected: { backgroundColor: '#E8EEF8' }, categoryText: { color: '#788398', fontSize: 10, fontWeight: '800', textTransform: 'capitalize' }, categorySelectedText: { color: '#2E95DF' },
  input: { color: '#1D1B2F', backgroundColor: '#FAFBFD', borderColor: '#E1E7EF', borderWidth: 1, borderRadius: 12, padding: 11, fontSize: 12, marginTop: 10 }, multiline: { minHeight: 95 }, note: { color: '#8794A6', fontSize: 10, lineHeight: 15, marginTop: 7 },
  primary: { backgroundColor: '#2E95DF', minHeight: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginTop: 13 }, primaryText: { color: 'white', fontSize: 13, fontWeight: '700' },
  ticketHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 }, status: { color: '#2E95DF', fontSize: 9, fontWeight: '700', textTransform: 'capitalize' }, reply: { backgroundColor: '#F4F6F9', borderRadius: 11, padding: 11, marginTop: 10 }, replyLabel: { color: '#2E95DF', fontSize: 8, fontWeight: '700', letterSpacing: 0.8 },
  signIn: { backgroundColor: '#E8EEF8', borderRadius: 12, padding: 13, alignItems: 'center' }, signInText: { color: '#2E95DF', fontWeight: '700', fontSize: 12 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 9, padding: 17 }, error: { color: '#B13D3D', backgroundColor: '#FFF0EF', borderRadius: 11, padding: 10, fontSize: 11, lineHeight: 16, marginTop: 9 }, notice: { color: '#168B78', fontSize: 11, marginTop: 8 },
})

export default accountScoped(HelpScreen)
