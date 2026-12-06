import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, BackHandler, FlatList, Keyboard, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { AssessmentHeader } from '@/components/AssessmentHeader'
import { Icon } from '@/components/Icon'
import { Reveal, MotionPressable as Pressable, ProgressFill } from '@/components/Motion'
import { palette as p } from '@/theme/palette'
import { useAppWidth } from '@/hooks/useAppWidth'
import { QuestionNavigator } from '@/components/QuestionNavigator'
import { QuestionAIHelp } from '@/components/QuestionAIHelp'
import { AccountRequired } from '@/components/AccountRequired'
import { accountScoped } from '@/components/accountScoped'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { AssessmentQuestion } from '@/components/AssessmentQuestion'
import { LoadState, sectionStyles as s } from '@/components/SectionUI'
import { useAuth } from '@/contexts/AuthContext'
import { useFocusedLearning } from '@/contexts/NavigationContext'
import { useLearner } from '@/contexts/LearnerContext'
import { answerComplete, readableAnswer, reviewAnswer, supportsQuestion } from '@/domain/assessment'
import type { QuestionResponse } from '@/domain/assessment-types'
import { getPracticeExams, getPracticeHistory, getPracticeQuestionBank, getPracticeReview, startPracticeAttempt, submitPracticeAttempt, type PracticeAttempt, type PracticeExam, type PracticeHistory, type PracticeResult } from '@/services/api'
function PracticeScreen() {
  const { user } = useAuth(), router = useRouter()
  const compact = useAppWidth() < 350
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const resetScroll = useRef(true)
  const moveQuestion = (next: number) => { resetScroll.current = true; setIndex(next); if (next === index) scroll.current?.scrollTo({ y: 0, animated: false }) }
  const account = useLearner()
  const [catalogRevision, setCatalogRevision] = useState(0)
  const [exams, setExams] = useState<PracticeExam[]>([])
  const [exam, setExam] = useState<PracticeExam | null>(null)
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [section, setSection] = useState<'tests' | 'history'>('tests')
  const [provider, setProvider] = useState('')
  const [attempt, setAttempt] = useState<PracticeAttempt | null>(null)
  const [result, setResult] = useState<PracticeResult | null>(null)
  const [history, setHistory] = useState<PracticeHistory[]>([])
  const [historyNext, setHistoryNext] = useState<number | null>(null)
  const [answers, setAnswers] = useState<Record<string, QuestionResponse>>({})
  const [flags, setFlags] = useState<string[]>([])
  const [index, setIndex] = useState(0)
  const [loading, setLoading] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [historyLoading, setHistoryLoading] = useState(false)
  const [confirm, setConfirm] = useState<'submit' | 'leave' | null>(null)
  useFocusedLearning(true)
  const busy = useRef(false)
  const generation = useRef(0)
  const historyGeneration = useRef(0)
  const load = useCallback(async () => {
    if (!user) return
    const id = ++generation.current
    setLoading(true); setError('')
    try { const items = await getPracticeExams(); if (id === generation.current) { setExams(items); setCatalogRevision(value => value + 1) } }
    catch (reason) { if (id === generation.current) setError(reason instanceof Error ? reason.message : 'Could not load exams.') }
    finally { if (id === generation.current) setLoading(false) }
  }, [user?.id])
  useFocusEffect(useCallback(() => { if (!attempt) void load(); return () => { generation.current++ } }, [load, Boolean(attempt)]))
  const loadHistory = useCallback(async (offset = 0) => {
    if (!user || !exam) return
    const ticket = ++historyGeneration.current
    setHistoryError(''); setHistoryLoading(true)
    try { const items = await getPracticeHistory(user.learner_id, exam.id, offset); if (ticket !== historyGeneration.current) return; setHistory(old => offset ? [...old, ...items] : items); setHistoryNext(items.length === 100 ? offset + 100 : null) }
    catch (reason) { if (ticket === historyGeneration.current) setHistoryError(reason instanceof Error ? reason.message : 'Could not load previous attempts.') }
    finally { if (ticket === historyGeneration.current) setHistoryLoading(false) }
  }, [user?.id, exam?.id])
  useFocusEffect(useCallback(() => { setHistory([]); setHistoryNext(null); if (exam) void loadHistory(); return () => { historyGeneration.current++ } }, [loadHistory]))
  const start = async (offset: number, count: number) => {
    if (!user || !exam || busy.current) return
    busy.current = true; setWorking(true); setError('')
    try {
      const bank = await getPracticeQuestionBank(exam.id)
      const selected = bank.slice(offset, offset + count)
      if (!selected.length || selected.some(question => !supportsQuestion(question))) { setError('This subtest has an incomplete question or answer area. No attempt was started.'); return }
      const next = await startPracticeAttempt(user.learner_id, exam.id, count, offset)
      setAttempt(next); setResult(null); setAnswers({}); setFlags([]); setIndex(0)
      if (next.questions.some(question => !supportsQuestion(question))) setError('Some question content changed on the server. An answer area is unavailable; contact support with this attempt ID before submitting.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not start this test.') }
    finally { busy.current = false; setWorking(false) }
  }
  const review = async (item: PracticeHistory) => {
    if (!user || busy.current) return
    busy.current = true; setWorking(true); setError('')
    try { const saved = await getPracticeReview(user.learner_id, item.id); setAttempt(saved); setResult(saved.result); setIndex(0) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not open attempt review.') }
    finally { busy.current = false; setWorking(false) }
  }
  const submit = async (exit = false) => {
    if (!attempt || result || busy.current) return
    if (attempt.questions.some(item => !supportsQuestion(item))) { setError('An answer area is unavailable. Contact support before submitting this attempt.'); setConfirm(null); return }
    busy.current = true; setWorking(true); setError('')
    try {
      const payload = attempt.questions.flatMap(question => answers[question.id] === undefined ? [] : [{ question_id: question.id, response: answers[question.id] }])
      let graded: PracticeResult
      try { graded = await submitPracticeAttempt(attempt.id, payload) }
      catch (reason) {
        // Recover a committed result after a lost response before offering retry.
        if (!user) throw reason
        let saved
        try { saved = await getPracticeReview(user.learner_id, attempt.id) } catch { throw reason }
        if (saved.status !== 'completed' || !saved.result) throw reason
        graded = saved.result
      }
      setIndex(0); setConfirm(null); resetScroll.current = true
      if (exit) { setAttempt(null); setResult(null); setAnswers({}); setFlags([]); setSection('history') }
      else setResult(graded)
      void Promise.allSettled([account?.refresh(), loadHistory()])
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit your test. Your answers and flags are kept for retry.'); setConfirm(null) }
    finally { busy.current = false; setWorking(false) }
  }
  const reset = () => { setAttempt(null); setResult(null); setAnswers({}); setFlags([]); setIndex(0); setConfirm(null); setError('') }
  const back = useCallback(() => {
    if (busy.current) return
    if (attempt && !result) { setConfirm('leave'); return }
    if (exam || attempt) { reset(); setExam(null); setSection('tests'); return }
    if (searchOpen) { setSearchOpen(false); setQuery(''); Keyboard.dismiss(); return }
    router.replace('/practice')
  }, [Boolean(attempt), Boolean(result), Boolean(exam), searchOpen, router])
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
    return () => subscription.remove()
  }, [back]))
  useLayoutEffect(() => { resetScroll.current = true; scroll.current?.scrollTo({ y: 0, animated: false }) }, [attempt?.id, Boolean(result), section, index])
  const visible = useMemo(() => exams.filter(item => (!provider || item.provider_name === provider) && `${item.name} ${item.exam_code ?? ''}`.toLowerCase().includes(query.toLowerCase())), [exams, provider, query])
  const question = attempt?.questions[index]
  const unanswered = attempt?.questions.filter(item => !answerComplete(item, answers[item.id])).length ?? 0
  const unsupported = attempt?.questions.some(item => !supportsQuestion(item))
  const answeredIds = attempt?.questions.filter(item => { const saved = result?.answers.find(row => row.question_id === item.id); return answerComplete(item, result ? reviewAnswer(item, saved?.response ?? saved?.selected_option_id ?? saved?.selected_option_ids) : answers[item.id]) }).map(item => item.id) ?? []
  const subtests = exam && exam.question_count > 0 ? Array.from({ length: Math.max(1, Math.floor(exam.question_count / 50)) }, (_, i) => ({ offset: i * 50, count: i === Math.max(1, Math.floor(exam.question_count / 50)) - 1 ? exam.question_count - i * 50 : 50 })) : []
  const providers = [...new Set(exams.map(item => item.provider_name))]
  const chooseExam = (item: PracticeExam) => { setExam(item); setSection('tests'); setError(''); Keyboard.dismiss() }
  const root = !exam && !attempt
  return <SafeAreaView style={layout.safe} edges={['top', 'left', 'right']}>
    <StatusBar barStyle="light-content"/>
    <AssessmentHeader backDisabled={working} rounded centered title={attempt ? result ? 'Test results' : compact ? `Question ${index + 1}/${attempt.total_questions}` : `Question ${index + 1} of ${attempt.total_questions}` : exam ? 'Choose a test' : 'Practice Tests'} backLabel={attempt && !result ? 'Leave this attempt' : root ? 'Back to Practice' : 'Back to practice tests'} onBack={root ? () => router.replace('/practice') : back} action={root ? <Pressable accessibilityRole="button" accessibilityLabel={searchOpen ? 'Close exam search' : 'Search practice exams'} accessibilityState={{ expanded: searchOpen }} onPress={() => { setSearchOpen(value => !value); if (searchOpen) { setQuery(''); Keyboard.dismiss() } }} style={layout.searchToggle}>{searchOpen ? <Text style={layout.searchClose}>×</Text> : <Icon name="search" color="#FFFFFF" size={24}/>}</Pressable> : attempt && !result ? <Pressable accessibilityRole="button" accessibilityLabel="Submit practice test" disabled={working || unsupported} onPress={() => setConfirm('submit')} style={[layout.submitAction, (working || unsupported) && layout.disabled]}><Text style={layout.submitActionText}>{working ? 'Saving…' : 'Submit'}</Text></Pressable> : <View style={{ width: 44 }}/>}/>
    <View style={layout.body}><AccountRequired>
      {root ? <>
        {searchOpen ? <View style={layout.searchRow}><Icon name="search" size={18} color={p.muted}/><TextInput autoFocus accessibilityLabel="Search practice exams" placeholder="Search exams or exam codes" placeholderTextColor="#94A3B6" value={query} onChangeText={setQuery} returnKeyType="search" style={layout.search}/>{query ? <Pressable accessibilityRole="button" accessibilityLabel="Clear exam search" onPress={() => setQuery('')} style={layout.clear}><Text style={layout.clearText}>×</Text></Pressable> : null}</View> : null}
        {providers.length > 1 ? <View style={layout.providers}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={layout.providerChips}>{['', ...providers].map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: provider === value }} onPress={() => setProvider(value)} style={[layout.chip, provider === value && layout.selectedChip]}><Text style={[layout.chipText, provider === value && { color: p.primaryDark }]}>{value || 'All providers'}</Text></Pressable>)}</ScrollView></View> : null}
        <View style={layout.listBar}><Text style={layout.caption}>{provider || 'ALL EXAMS'}</Text><Text style={layout.listCount}>{visible.length} {visible.length === 1 ? 'exam' : 'exams'}</Text></View>
        <Reveal replayKey={`${catalogRevision}:${provider}`} testID="practice-catalog-motion" style={{ flex: 1 }}><FlatList testID="practice-exam-list" data={visible} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ flexGrow: 1, paddingTop: 6, paddingBottom: 8 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()}/>} ListHeaderComponent={<LoadState loading={loading && !exams.length} error={error} onRetry={() => void load()}/>} ListEmptyComponent={!loading && !error ? <View style={layout.empty}><Icon name="book" size={30} color={p.primary}/><Text style={layout.rowTitle}>No matching practice exams</Text><Text style={layout.copy}>{query || provider ? 'Try another search or provider.' : 'Published exams will appear here when available.'}</Text></View> : undefined} renderItem={({ item }) => <Pressable testID="practice-exam-row" accessibilityRole="button" accessibilityLabel={item.name} accessibilityHint="Open practice tests and previous attempts" onPress={() => chooseExam(item)} style={({ pressed }) => [layout.examRow, pressed && layout.pressed]}><View style={layout.bookIcon}><Icon name="book" color={p.primary}/></View><View style={layout.grow}><Text numberOfLines={2} style={layout.rowTitle}>{item.name}</Text><Text numberOfLines={2} style={layout.rowDetail}>{[item.provider_name, item.exam_code, item.level].filter(Boolean).join(' · ')}</Text>{item.availability === 'retired' || !item.question_bank_available ? <Text style={layout.unavailable}>{item.availability === 'retired' ? 'Retired · previous attempts available' : 'Questions not available yet'}</Text> : item.availability !== 'available' ? <Text style={layout.unavailable}>{item.availability.replaceAll('_', ' ')}</Text> : null}</View><View style={layout.questionBadge}><Text style={layout.questionNumber}>{item.question_count}</Text><Text style={layout.questionLabel}>questions</Text></View><Text style={layout.chevron}>›</Text></Pressable>}/></Reveal>
      </> : exam && !attempt ? <>
        <View style={layout.courseBar}><Text style={layout.caption}>{[exam.provider_name, exam.exam_code].filter(Boolean).join(' · ')}</Text><Text style={layout.courseName}>{exam.name}</Text><Text style={layout.copy}>{exam.question_count} questions · {exam.level}</Text></View>
        <View accessibilityRole="tablist" style={layout.tabs}>{(['tests', 'history'] as const).map(value => <Pressable key={value} accessibilityRole="tab" accessibilityLabel={value === 'tests' ? 'Tests' : 'History'} accessibilityState={{ selected: section === value }} aria-selected={section === value} onPress={() => setSection(value)} style={[layout.tab, section === value && layout.selectedTab]}><Icon name={value === 'tests' ? 'book' : 'trophy'} size={17} color={section === value ? p.primaryDark : p.muted}/><Text style={[layout.tabText, section === value && { color: p.primaryDark }]}>{value === 'tests' ? 'Tests' : 'History'}</Text></Pressable>)}</View>
        <Reveal replayKey={`${section}:${section === 'history' ? history.length : 0}`} style={{ flex: 1 }}><ScrollView ref={scroll} contentContainerStyle={layout.listContent} keyboardShouldPersistTaps="handled">
          {error ? <Text accessibilityRole="alert" style={layout.error}>{error}</Text> : null}
          {section === 'tests' ? exam.question_bank_available && exam.availability !== 'retired' && subtests.length > 0 ? subtests.map((test, i) => <Pressable key={test.offset} testID="practice-subtest-row" accessibilityRole="button" accessibilityLabel={`Start practice test${subtests.length > 1 ? ` ${i + 1}` : ''}`} accessibilityHint={`Questions ${test.offset + 1} through ${test.offset + test.count}`} disabled={working || test.count < 1 || test.offset > 500} onPress={() => void start(test.offset, test.count)} style={({ pressed }) => [layout.testRow, pressed && layout.pressed, (working || test.count < 1 || test.offset > 500) && layout.disabled]}><View style={layout.testNumber}><Text style={layout.testNumberText}>{String(i + 1).padStart(2, '0')}</Text></View><View style={layout.grow}><Text style={layout.rowTitle}>Practice test {i + 1}</Text><Text style={layout.rowDetail}>Questions {test.offset + 1}–{test.offset + test.count}</Text></View><Text style={layout.startText}>{working ? 'Preparing…' : 'Start'}</Text><Text style={layout.chevron}>›</Text></Pressable>) : <View style={layout.empty}><Icon name="lock" color={p.muted} size={28}/><Text style={layout.copy}>This question bank is not available for new attempts. You can still review previous attempts in History.</Text></View> : <>
            {historyLoading ? <ActivityIndicator accessibilityLabel="Loading previous attempts" color={p.primary} style={{ margin: 24 }}/> : null}
            {historyError ? <LoadState loading={false} error={historyError} onRetry={() => void loadHistory()}/> : null}
            {history.map(item => <Pressable accessibilityRole="button" accessibilityLabel={`Review attempt, ${item.score} of ${item.total_questions}, ${item.score_percentage}%`} disabled={working} key={item.id} onPress={() => void review(item)} style={({ pressed }) => [layout.testRow, pressed && layout.pressed]}><View style={layout.testNumber}><Icon name="trophy" color={item.passed ? p.success : p.muted}/></View><View style={layout.grow}><Text style={layout.rowTitle}>{item.score}/{item.total_questions} · {item.score_percentage}%</Text><Text style={layout.rowDetail}>{item.passed ? 'Passed' : 'Needs review'} · {new Date(item.completed_at).toLocaleString()}</Text></View><Text style={layout.chevron}>›</Text></Pressable>)}
            {!history.length && !historyError && !historyLoading ? <View style={layout.empty}><Icon name="trophy" color={p.primary} size={30}/><Text style={layout.rowTitle}>Your results will appear here</Text><Text style={layout.copy}>Complete a practice test, then review every answer.</Text></View> : null}
            {historyNext != null ? <Pressable accessibilityRole="button" onPress={() => void loadHistory(historyNext)} style={s.button}><Text style={s.buttonText}>Load more attempts</Text></Pressable> : null}
          </>}
        </ScrollView></Reveal>
      </> : attempt ? <>
        {result ? <View style={layout.resultBar}><View><Text style={layout.score}>{result.score} / {result.total_questions}</Text><Text style={layout.copy}>Pass mark: {result.pass_threshold}%</Text></View><Text style={[layout.resultBadge, result.passed && layout.passedBadge]}>{result.passed ? 'Passed' : 'Needs review'}</Text></View> : <View style={layout.progressBar}><View style={layout.progressLabels}><Text numberOfLines={1} style={[layout.rowDetail, layout.grow]}>{exam?.exam_code || exam?.name || 'Practice test'}</Text><Text style={layout.rowDetail}>{attempt.total_questions - unanswered}/{attempt.total_questions} answered</Text></View><View accessible accessibilityRole="progressbar" accessibilityLabel="Questions answered" accessibilityValue={{ min: 0, max: attempt.total_questions, now: attempt.total_questions - unanswered }} style={layout.track}><ProgressFill fraction={(attempt.total_questions - unanswered) / attempt.total_questions} color={p.primary}/></View></View>}
        <View style={layout.questionToolbar}><View style={layout.grow}><QuestionNavigator key={`${attempt.id}-${Boolean(result)}`} presentation="sheet" review={Boolean(result)} ids={attempt.questions.map(item => item.id)} current={index} answered={answeredIds} flagged={flags} onSelect={moveQuestion}/></View>{!result && question ? <Pressable accessibilityRole="checkbox" accessibilityLabel="Flag for review" accessibilityHint="Mark this question to revisit before submitting" accessibilityState={{ checked: flags.includes(question.id), disabled: working }} aria-checked={flags.includes(question.id)} disabled={working} onPress={() => setFlags(old => old.includes(question.id) ? old.filter(id => id !== question.id) : [...old, question.id])} style={[layout.flagAction, flags.includes(question.id) && layout.flaggedAction]}><Icon name="flag" size={18} color={flags.includes(question.id) ? p.warning : p.text}/><Text style={[layout.flagText, flags.includes(question.id) && { color: p.warning }]}>{flags.includes(question.id) ? 'Flagged' : 'Flag'}</Text></Pressable> : null}</View>
        <Reveal replayKey={`${attempt.id}:${Boolean(result)}:${index}`} style={{ flex: 1 }}><ScrollView testID="practice-question-scroll" ref={scroll} onContentSizeChange={() => { if (resetScroll.current) { scroll.current?.scrollTo({ y: 0, animated: false }); resetScroll.current = false } }} contentContainerStyle={layout.questionContent} keyboardShouldPersistTaps="handled">
          {error ? <Text accessibilityRole="alert" style={layout.error}>{error}</Text> : null}
          {result ? <><Text style={layout.reviewTitle}>Review your answers</Text>{attempt.questions.slice(index, index + 1).map(item => { const answer = result.answers.find(row => row.question_id === item.id); return <View key={item.id} style={layout.questionCard}><Text style={layout.caption}>QUESTION {index + 1} · {answer?.is_correct ? 'CORRECT' : 'INCORRECT'}</Text><AssessmentQuestion raw={item} response={reviewAnswer(item, answer?.response ?? answer?.selected_option_id ?? answer?.selected_option_ids)} onChange={() => undefined} disabled/><Text style={s.copy}>Your answer: {readableAnswer(item, answer?.response ?? answer?.selected_option_id ?? answer?.selected_option_ids)}</Text><Text style={s.copy}>Correct answer: {readableAnswer(item, answer?.correct_response ?? answer?.correct_option_id ?? answer?.correct_option_ids)}</Text>{answer?.explanation ? <Text style={s.copy}>{answer.explanation}</Text> : null}<QuestionAIHelp question={item} selected={answer?.response ?? answer?.selected_option_id ?? answer?.selected_option_ids} correct={answer?.correct_response ?? answer?.correct_option_id ?? answer?.correct_option_ids} explanation={answer?.explanation} examCode={exam?.exam_code}/></View> })}</> : question ? <View style={layout.questionCard}><AssessmentQuestion raw={question} response={answers[question.id]} onChange={response => setAnswers(old => ({ ...old, [question.id]: response }))} disabled={working}/></View> : null}
        </ScrollView></Reveal>
      </> : null}
      <SafeAreaView edges={['bottom']} style={attempt ? layout.footer : layout.bottomInset}>
        {attempt ? <View style={layout.controls}><Pressable accessibilityRole="button" disabled={index === 0 || working} onPress={() => moveQuestion(index - 1)} style={[layout.previous, (index === 0 || working) && layout.disabled]}><Text style={layout.previousText}>{result ? 'Previous result' : 'Previous'}</Text></Pressable>{index < attempt.questions.length - 1 ? <Pressable accessibilityRole="button" disabled={working} onPress={() => moveQuestion(index + 1)} style={[layout.next, working && layout.disabled]}><Text style={layout.nextText}>{result ? 'Next result' : 'Next'}</Text></Pressable> : result ? <Pressable accessibilityRole="button" onPress={back} style={layout.next}><Text style={layout.nextText}>Done</Text></Pressable> : <Pressable accessibilityRole="button" disabled={working || unsupported} accessibilityLabel="Review and submit" onPress={() => setConfirm('submit')} style={[layout.next, (working || unsupported) && layout.disabled]}><Text style={layout.nextText}>{working ? 'Submitting…' : 'Review and submit'}</Text></Pressable>}</View> : null}
      </SafeAreaView>
    </AccountRequired></View>
    <ConfirmDialog visible={Boolean(confirm)} title={confirm === 'leave' ? 'Submit and exit this test?' : 'Submit your practice test?'} message={`${confirm === 'leave' ? 'Your test will be graded and saved in History. ' : ''}${unanswered ? `${unanswered} unanswered question(s) will be marked incorrect. ` : 'All questions have an answer. '}${flags.length ? `${flags.length} flagged question(s) remain for review. ` : ''}You cannot change answers after submission.`} working={working} onCancel={() => setConfirm(null)} onConfirm={() => void submit(confirm === 'leave')} confirmLabel={confirm === 'leave' ? 'Submit and exit' : 'Submit test'} cancelLabel={confirm === 'leave' ? 'Keep practising' : 'Cancel'}/>

  </SafeAreaView>
}
const layout = StyleSheet.create({
  safe: { flex: 1, backgroundColor: p.primary }, body: { flex: 1, backgroundColor: p.background }, grow: { flex: 1, minWidth: 0 }, disabled: { opacity: .45 }, pressed: { backgroundColor: '#EDF6FD' },
  searchToggle: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF30', justifyContent: 'center', alignItems: 'center' }, searchClose: { color: '#FFFFFF', fontSize: 30 }, searchRow: { minHeight: 48, paddingLeft: 16, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderColor: p.border }, search: { flex: 1, minWidth: 0, paddingVertical: 13, paddingRight: 12, color: p.ink, fontSize: 14 }, clear: { height: 44, width: 44, justifyContent: 'center', alignItems: 'center' }, clearText: { color: p.muted, fontSize: 24 },
  providers: { maxHeight: 58, borderBottomWidth: 1, borderColor: p.border }, providerChips: { paddingHorizontal: 12, paddingVertical: 8, gap: 8 }, chip: { minHeight: 40, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, justifyContent: 'center', borderWidth: 1, borderColor: p.border }, selectedChip: { backgroundColor: p.primarySoft, borderColor: p.primary }, chipText: { fontSize: 12, color: p.muted, fontWeight: '600' },
  listBar: { minHeight: 40, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: p.background }, caption: { color: '#6A8095', fontSize: 10, lineHeight: 16, letterSpacing: .5, fontWeight: '700' }, listCount: { color: p.muted, fontSize: 11 },
  examRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 12, minHeight: 76, borderWidth: 1, borderColor: p.border, borderRadius: 16, marginHorizontal: 12, marginBottom: 8, backgroundColor: '#FFFFFF' }, bookIcon: { width: 40, height: 40, borderRadius: 13, justifyContent: 'center', alignItems: 'center', backgroundColor: p.primarySoft }, rowTitle: { color: p.ink, fontSize: 15, lineHeight: 21, fontWeight: '600' }, rowDetail: { color: p.muted, fontSize: 11, lineHeight: 17, marginTop: 2 }, unavailable: { fontSize: 11, lineHeight: 17, color: p.warning, marginTop: 3 }, questionBadge: { alignItems: 'center', minWidth: 42 }, questionNumber: { color: p.primaryDark, fontSize: 16, fontWeight: '700' }, questionLabel: { color: p.muted, fontSize: 9, lineHeight: 14 }, chevron: { color: '#7B9FBC', fontSize: 24 },
  courseBar: { paddingHorizontal: 14, paddingVertical: 12, gap: 3, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: p.border, borderRadius: 18, marginHorizontal: 12, marginTop: 10, marginBottom: 2 }, courseName: { color: p.ink, fontSize: 18, lineHeight: 24, fontWeight: '700' }, copy: { color: p.muted, fontSize: 12, lineHeight: 19 },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: 15, backgroundColor: '#E8EFF7', marginHorizontal: 12, marginVertical: 8 }, tab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 40, padding: 10, borderRadius: 11 }, selectedTab: { backgroundColor: '#FFFFFF' }, tabText: { color: p.muted, fontSize: 13, fontWeight: '700' }, listContent: { flexGrow: 1, paddingTop: 4, paddingBottom: 16 }, testRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 12, borderWidth: 1, borderColor: p.border, borderRadius: 16, marginHorizontal: 12, marginBottom: 8, backgroundColor: '#FFFFFF' }, testNumber: { height: 40, width: 40, borderRadius: 13, justifyContent: 'center', alignItems: 'center', backgroundColor: p.primarySoft }, testNumberText: { color: p.primaryDark, fontSize: 15, fontWeight: '700' }, startText: { fontSize: 12, fontWeight: '700', color: p.primaryDark },
  progressBar: { paddingTop: 8, borderWidth: 1, borderColor: p.border, borderRadius: 15, marginHorizontal: 12, marginTop: 8, overflow: 'hidden', backgroundColor: '#FFFFFF' }, progressLabels: { paddingHorizontal: 16, paddingBottom: 9, flexDirection: 'row', alignItems: 'center', gap: 10 }, track: { height: 4, backgroundColor: '#E8EDF3', overflow: 'hidden' }, fill: { height: '100%', backgroundColor: p.primary }, questionContent: { paddingHorizontal: 12, paddingTop: 4, paddingBottom: 24 }, questionCard: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: p.border, backgroundColor: '#FFFFFF' }, submitAction: { minWidth: 64, minHeight: 44, paddingHorizontal: 8, borderRadius: 13, justifyContent: 'center', alignItems: 'center', backgroundColor: '#FFFFFF30' }, submitActionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' }, questionToolbar: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 12, paddingTop: 10, paddingBottom: 8 }, flagAction: { minWidth: 88, minHeight: 44, paddingHorizontal: 10, borderRadius: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#EAF1F8', borderWidth: 1, borderColor: 'transparent' }, flaggedAction: { backgroundColor: '#FFF4D9', borderColor: '#E5C78D' }, flagText: { color: p.text, fontSize: 12, fontWeight: '600' },
  resultBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 15, paddingHorizontal: 16, backgroundColor: '#F2F8FD', borderWidth: 1, borderColor: p.border, borderRadius: 18, marginHorizontal: 12, marginTop: 10 }, score: { color: p.ink, fontSize: 27, lineHeight: 34, fontWeight: '800' }, resultBadge: { color: p.warning, backgroundColor: '#FFF4DC', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, fontSize: 12, fontWeight: '700' }, passedBadge: { color: p.success, backgroundColor: p.successSoft }, reviewTitle: { color: p.ink, fontSize: 16, fontWeight: '700', marginTop: 5 },
  bottomInset: { backgroundColor: p.background }, footer: { padding: 12, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderColor: p.border, borderTopLeftRadius: 20, borderTopRightRadius: 20 }, controls: { flexDirection: 'row', gap: 12 }, previous: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: p.border }, previousText: { color: '#537590', fontSize: 13, fontWeight: '700' }, next: { flex: 1.5, minHeight: 50, paddingVertical: 12, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: p.primary, borderBottomWidth: 3, borderColor: p.primaryDark, borderRadius: 14 }, nextText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', textAlign: 'center' }, empty: { paddingHorizontal: 24, paddingVertical: 35, alignItems: 'center', gap: 12 }, error: { color: p.danger, backgroundColor: '#FFF0ED', margin: 16, padding: 12, borderRadius: 12, fontSize: 12, lineHeight: 19 },
})
export default accountScoped(PracticeScreen)
