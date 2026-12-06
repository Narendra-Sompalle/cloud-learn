import { MotionPressable as Pressable, ProgressFill, Reveal, SelectionPop } from '@/components/Motion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { QuestionNavigator } from '@/components/QuestionNavigator'
import { AIHelp } from '@/components/AIHelp'
import { LessonCelebration } from '@/components/LessonCelebration'
import { LevelProgress } from '@/components/LevelProgress'
import { LevelRewardCard } from '@/components/LevelRewardCard'
import { reviewPrompt } from '@/components/QuestionAIHelp'
import { accountScoped } from '@/components/accountScoped'
import { useLearner } from '@/contexts/LearnerContext'
import { ApiError, getQuiz, getTopicQuizzes, pathTitle, pathTopics, getLearnerCatalog, submitQuiz as sendQuiz, type QuizDetail, type QuizResult } from '@/services/api'
import type { CatalogPath } from '@/types/catalog'
import { useAuth } from '@/contexts/AuthContext'

function TopicQuizScreen() {
  const { pathId, topicId } = useLocalSearchParams<{ pathId: string; topicId: string }>()
  const { user } = useAuth()
  const account = useLearner()
  const [questionIndex, setQuestionIndex] = useState(0)
  const inFlight = useRef(false)
  const [path, setPath] = useState<CatalogPath | null>(null)
  const [quiz, setQuiz] = useState<QuizDetail | null>(null)
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [result, setResult] = useState<QuizResult | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    let active = true
    if (!user) { setError('Sign in to take this quiz.'); setLoading(false); return () => { active = false } }
    setLoading(true)
    setError('')
    setQuiz(null); setResult(null); setSelected({}); setQuestionIndex(0)
    inFlight.current = false
    void Promise.all([getLearnerCatalog(), getTopicQuizzes(topicId)]).then(async ([paths, available]) => {
      if (!active) return
      const selectedPath = paths.find(item => item.id === pathId) ?? null
      if (!selectedPath || !pathTopics(selectedPath).some(topic => topic.id === topicId)) throw new Error('This quiz is not available in the selected course.')
      setPath(selectedPath)
      if (!available.length) throw new Error('No published quiz is available for this topic yet.')
      const detail = await getQuiz(available[0].id)
      if (!active) return
      if (!detail.questions.length) throw new Error('This quiz has no published questions yet.')
      setQuiz(detail)
    }).catch(reason => { if (active) setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : 'Could not load this quiz.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [pathId, topicId, user])

  const questions = useMemo(() => [...(quiz?.questions ?? [])].sort((a, b) => a.position - b.position), [quiz])
  const unanswered = questions.filter(question => !selected[question.id]).length
  const submit = async () => {
    if (!quiz || !path || !user || working || inFlight.current || result) return
    if (unanswered) { setError(`Answer all ${questions.length} questions before submitting. ${unanswered} remaining.`); return }
    inFlight.current = true
    setWorking(true)
    setError('')
    try {
      const graded = await sendQuiz(quiz.id, user.learner_id, path.id, questions.map(question => ({ question_id: question.id, option_id: selected[question.id] })))
      setResult(graded)
      await account?.refresh()
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : 'Your answers could not be submitted. Check your connection and try again.')
    } finally { inFlight.current = false; setWorking(false) }
  }

  const reviewByQuestion = new Map((result?.answers ?? []).map(answer => [answer.question_id, answer]))

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" onPress={() => router.replace({ pathname: '/lesson/[pathId]/[topicId]', params: { pathId, topicId } })} style={styles.back}><Text style={styles.backText}>‹  Back to lesson</Text></Pressable>
        {loading ? <View style={styles.loading}><ActivityIndicator color="#2E95DF" /><Text style={styles.muted}>Loading published quiz…</Text></View> : null}
        {error && !loading && !quiz ? <View style={styles.errorCard}><Text style={styles.heading}>Quiz unavailable</Text><Text style={styles.muted}>{error}</Text><Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.secondary}><Text style={styles.secondaryText}>Return to lesson</Text></Pressable></View> : null}
        {quiz && path && !loading ? <>
          <Text style={styles.eyebrow}>{pathTitle(path).toUpperCase()}</Text>
          <Text style={styles.heading}>{quiz.title}</Text>
          <Text style={styles.muted}>{questions.length} questions · Pass mark {quiz.pass_percent}%</Text>
          {result ? <LessonCelebration passed={result.passed} score={result.score} total={result.total} passPercent={result.pass_percent} xp={result.xp_awarded}/> : <Text style={styles.instructions}>Choose one answer for each question. Finish the quiz to see your score and answer explanations.</Text>}
          {result && result.xp_awarded > 0 ? <View style={{ marginTop: 16 }}><LevelProgress wallet={account?.wallet} onRewards={() => router.push('/wallet')}/></View> : null}
          {result?.level_reward ? <View style={{ marginTop: 16 }}><Text style={styles.resultTitle}>Level {result.level_reward.level} unlocked!</Text><Text style={styles.muted}>Your level reward is ready.</Text><LevelRewardCard key={result.level_reward.id} reward={result.level_reward}/></View> : null}

          {!result ? <QuestionNavigator ids={questions.map(item => item.id)} current={questionIndex} answered={questions.filter(item => selected[item.id]).map(item => item.id)} onSelect={setQuestionIndex}/> : null}
          {!result ? <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: questions.length, now: questionIndex + 1 }} style={{ height: 5, backgroundColor: '#E2E4EC', borderRadius: 4, marginTop: 18 }}><ProgressFill fraction={(questionIndex + 1) / questions.length} color="#2E95DF"/></View> : null}
          {(result ? questions : questions.slice(questionIndex, questionIndex + 1)).map((question) => {
            const index = questions.findIndex(item => item.id === question.id)
            const review = reviewByQuestion.get(question.id)
            return <Reveal key={question.id} style={styles.questionCard}>
              <Text style={styles.questionNumber}>QUESTION {index + 1} OF {questions.length}</Text>
              <Text style={styles.prompt}>{question.prompt}</Text>
              {question.options.map(option => {
                const isSelected = selected[question.id] === option.id
                const isCorrect = review?.correct_option_id === option.id
                const wasChosenWrong = review?.selected_option_id === option.id && !review.correct
                return <Pressable key={option.id} accessibilityRole="radio" accessibilityState={{ checked: isSelected }} aria-checked={isSelected} disabled={!!result || working} onPress={() => { setSelected(current => ({ ...current, [question.id]: option.id })); setError('') }} style={[styles.option, isSelected && styles.optionSelected, isCorrect && styles.optionCorrect, wasChosenWrong && styles.optionWrong]}>
                  <SelectionPop active={isSelected} style={[styles.radio, isSelected && styles.radioSelected, isCorrect && styles.radioCorrect]} />
                  <Text style={styles.optionText}>{option.option_text}</Text>
                </Pressable>
              })}
              {review ? <View style={styles.explanation}><Text style={styles.explanationTitle}>{review.correct ? 'Correct' : 'Review this answer'}</Text><Text style={styles.explanationText}>{review.explanation}</Text><AIHelp title="AI explanation" context={{ kind: 'lesson', pathId, topicId, purpose: 'exam_review' }} prompt={reviewPrompt(question, review.selected_option_id, review.correct_option_id, review.explanation)}/></View> : null}
            </Reveal>
          })}
          {error ? <Text accessibilityRole="alert" style={styles.submitError}>{error}</Text> : null}
          {result ? <Pressable accessibilityRole="button" onPress={() => result.passed ? router.dismissTo({ pathname: '/path/[id]', params: { id: pathId } }) : router.back()} style={styles.primary}><Text style={styles.primaryText}>{result.passed ? 'Continue learning →' : 'Review lesson'}</Text></Pressable> : questionIndex < questions.length - 1 ? <Pressable accessibilityRole="button" disabled={!selected[questions[questionIndex].id]} onPress={() => setQuestionIndex(value => value + 1)} style={[styles.primary, !selected[questions[questionIndex].id] && styles.disabled]}><Text style={styles.primaryText}>Next question →</Text></Pressable> : <Pressable accessibilityRole="button" disabled={working} onPress={() => void submit()} style={[styles.primary, working && styles.disabled]}>
            {working ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Submit quiz{unanswered ? ` · ${unanswered} left` : ''}</Text>}
          </Pressable>}
        </> : null}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F9FC' },
  content: { paddingHorizontal: 20, paddingBottom: 38 },
  back: { paddingVertical: 11, marginBottom: 14 },
  backText: { color: '#2E95DF', fontWeight: '800', fontSize: 14 },
  eyebrow: { color: '#2E95DF', fontSize: 10, fontWeight: '700', letterSpacing: 1.1, marginBottom: 7 },
  heading: { color: '#1D1B2F', fontSize: 25, lineHeight: 32, fontWeight: '700' },
  muted: { color: '#788398', fontSize: 13, lineHeight: 20, marginTop: 7 },
  instructions: { color: '#62738C', fontSize: 13, lineHeight: 20, marginTop: 17, marginBottom: 4 },
  questionCard: { backgroundColor: 'white', borderColor: '#E2E4EC', borderWidth: 1, borderRadius: 18, padding: 17, marginTop: 15 },
  questionNumber: { color: '#8794A6', letterSpacing: 1, fontWeight: '700', fontSize: 9 },
  prompt: { color: '#1D1B2F', fontWeight: '800', fontSize: 16, lineHeight: 23, marginTop: 9, marginBottom: 13 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: '#F9FAFC', borderColor: '#E2E4EC', borderWidth: 1, borderRadius: 13, padding: 12, marginTop: 8 },
  optionSelected: { borderColor: '#318FE3', backgroundColor: '#F0F3FF' },
  optionCorrect: { borderColor: '#168B78', backgroundColor: '#EAF8F0' },
  optionWrong: { borderColor: '#C43B3B', backgroundColor: '#FFF0EF' },
  radio: { width: 18, height: 18, borderRadius: 10, borderWidth: 1.5, borderColor: '#A5B0BF' },
  radioSelected: { borderWidth: 5, borderColor: '#318FE3' },
  radioCorrect: { borderColor: '#168B78' },
  optionText: { flex: 1, color: '#43556C', fontSize: 13, lineHeight: 19 },
  explanation: { padding: 12, backgroundColor: '#F3F6FA', borderRadius: 12, marginTop: 12 },
  explanationTitle: { color: '#334B6D', fontWeight: '700', fontSize: 12, marginBottom: 4 },
  explanationText: { color: '#788398', fontSize: 12, lineHeight: 18 },
  resultCard: { padding: 17, borderRadius: 17, marginTop: 17 },
  passed: { backgroundColor: '#E8F6EE' },
  failed: { backgroundColor: '#FFF3E7' },
  resultTitle: { color: '#1D1B2F', fontSize: 18, fontWeight: '700' },
  resultText: { color: '#5F7087', fontSize: 13, marginTop: 5 },
  xp: { color: '#168B78', fontSize: 12, fontWeight: '700', marginTop: 7 },
  primary: { backgroundColor: '#2E95DF', minHeight: 52, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginTop: 18 },
  primaryText: { color: 'white', fontWeight: '700', fontSize: 14 },
  disabled: { opacity: 0.7 },
  submitError: { color: '#B13D3D', fontSize: 12, marginTop: 12, lineHeight: 18 },
  secondary: { paddingHorizontal: 13, paddingVertical: 11, borderRadius: 12, backgroundColor: '#E8EEF8', alignSelf: 'flex-start', marginTop: 14 },
  secondaryText: { color: '#2E95DF', fontWeight: '800', fontSize: 13 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 24 },
  errorCard: { padding: 18, backgroundColor: 'white', borderRadius: 17 },
})

export default accountScoped(TopicQuizScreen)
