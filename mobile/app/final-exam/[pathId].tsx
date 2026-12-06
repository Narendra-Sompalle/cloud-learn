import { MotionPressable as Pressable } from '@/components/Motion'
import { useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { accountScoped } from '@/components/accountScoped'
import { AccountRequired } from '@/components/AccountRequired'
import { MobileHeader } from '@/components/MobileHeader'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { AssessmentQuestion } from '@/components/AssessmentQuestion'
import { readableAnswer } from '@/domain/assessment'
import type { QuestionResponse } from '@/domain/assessment-types'
import { LoadState, sectionStyles as s } from '@/components/SectionUI'
import { completionApi, type FinalAttempt, type FinalResult } from '@/services/completion'
function FinalExamScreen() {
  const { pathId } = useLocalSearchParams<{ pathId: string }>()
  const { user } = useAuth()
  const account = useLearner()
  const router = useRouter()
  const [attempt, setAttempt] = useState<FinalAttempt | null>(null)
  const [result, setResult] = useState<FinalResult | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [index, setIndex] = useState(0)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const busy = useRef(false)
  const start = async () => {
    if (!user || !pathId || busy.current) return
    busy.current = true; setWorking(true); setError('')
    try { setAttempt(await completionApi.start(user.learner_id, pathId)); setAnswers({}); setResult(null); setIndex(0) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not start the final exam.') }
    finally { busy.current = false; setWorking(false) }
  }
  const submit = async () => {
    if (!attempt || result || busy.current) return
    busy.current = true; setWorking(true); setError('')
    try { setResult(await completionApi.submit(attempt.attempt_id, Object.entries(answers).map(([question_id, selected_option_id]) => ({ question_id, selected_option_id })))); setConfirm(false); await account?.refresh() }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit. Your answers are kept for retry.'); setConfirm(false) }
    finally { busy.current = false; setWorking(false) }
  }
  const question = attempt?.questions[index]
  const unanswered = attempt?.questions.filter(item => !answers[item.id]).length ?? 0
  return <SafeAreaView style={s.safe} edges={['top', 'bottom']}><ScrollView contentContainerStyle={s.content}><MobileHeader active="learn"/><Text style={s.kicker}>COMPLETE YOUR LEARNING PATH</Text><Text style={s.title}>Course final exam</Text><AccountRequired>
    <LoadState loading={working && !attempt} error={error} onRetry={() => attempt ? void submit() : void start()}/>
    {!attempt ? <View style={s.card}><Text style={s.cardTitle}>Ready for the final step?</Text><Text style={s.copy}>Master every required topic before starting. Your completed topics determine eligibility. Passing can issue a certificate to the same account you use on the web.</Text><Pressable accessibilityRole="button" disabled={working} onPress={() => void start()} style={s.button}><Text style={s.buttonText}>Start final exam</Text></Pressable></View> : !result && question ? <><Text style={s.copy}>Question {index + 1} of {attempt.total_questions}</Text><View style={s.card}><AssessmentQuestion raw={question} response={answers[question.id]} onChange={(response: QuestionResponse) => { if (typeof response === 'string') setAnswers(old => ({ ...old, [question.id]: response })) }} disabled={working}/></View><View style={s.chips}><Pressable accessibilityRole="button" disabled={index >= attempt.questions.length - 1 || working} onPress={() => setIndex(value => value + 1)} style={s.chip}><Text style={s.chipText}>Next</Text></Pressable></View><Pressable accessibilityRole="button" disabled={working} onPress={() => setConfirm(true)} style={s.button}><Text style={s.buttonText}>Submit final exam</Text></Pressable></> : null}
    {result ? <><View style={[s.card, { backgroundColor: '#E8F5FE' }]}><Text style={s.title}>{result.passed ? 'Course complete!' : 'Keep practicing'}</Text><Text style={s.cardTitle}>{result.score} / {result.total_questions}</Text><Text style={s.copy}>Pass mark: {result.pass_threshold}%</Text>{result.certificate ? <><Text style={s.copy}>Certificate {result.certificate.certificate_number} is saved to your profile.</Text><Pressable accessibilityRole="button" onPress={() => router.push('/profile?tab=achievements')} style={s.button}><Text style={s.buttonText}>View your certificate</Text></Pressable></> : null}</View>{attempt?.questions.map(item => { const answer = result.answers.find(row => row.question_id === item.id); return <View key={item.id} style={s.card}><AssessmentQuestion raw={item} response={answer?.selected_option_id ?? undefined} onChange={() => undefined} disabled/><Text style={s.copy}>Correct answer: {readableAnswer(item, answer?.correct_option_id)}</Text><Text style={s.copy}>{answer?.explanation}</Text></View> })}{!result.passed ? <Pressable accessibilityRole="button" onPress={() => { setAttempt(null); setResult(null) }} style={s.button}><Text style={s.buttonText}>Prepare another attempt</Text></Pressable> : null}</> : null}
    <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: '/path/[id]', params: { id: pathId } })} style={s.button}><Text style={s.buttonText}>Back to course</Text></Pressable>
  </AccountRequired></ScrollView><ConfirmDialog visible={confirm} title="Submit final exam?" message={`${unanswered} unanswered question(s) will be marked incorrect. Your attempt will be graded, and a passing result can earn a course certificate.`} working={working} onCancel={() => setConfirm(false)} onConfirm={() => void submit()} confirmLabel="Submit for grading"/></SafeAreaView>
}
export default accountScoped(FinalExamScreen)
