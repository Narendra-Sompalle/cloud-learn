import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, BackHandler, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { AccountRequired } from '@/components/AccountRequired'
import { CHALLENGE_QUESTION_MS, clearChallengeTurn, elapsedChallengeTurn, restoreChallengeTurn, saveChallengeTurn, type ChallengeTurn } from '@/domain/challenge-turn'
import { QuestionNavigator } from '@/components/QuestionNavigator'
import { AIHelp } from '@/components/AIHelp'
import { accountScoped } from '@/components/accountScoped'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { AssessmentQuestion } from '@/components/AssessmentQuestion'
import { ChallengeAction, ChallengeEmpty, ChallengeHeader, Matchup, c } from '@/components/challenges/ChallengeUI'
import { Float, Reveal, MotionPressable as Pressable } from '@/components/Motion'
import { Explorer } from '@/components/Explorer'
import { Icon } from '@/components/Icon'
import { useAuth } from '@/contexts/AuthContext'
import { useLearner } from '@/contexts/LearnerContext'
import { answerComplete, readableAnswer, supportsQuestion } from '@/domain/assessment'
import type { QuestionResponse } from '@/domain/assessment-types'
import { challengesApi, type Challenge, type ChallengeMode } from '@/services/challenges'
import { palette as p } from '@/theme/palette'

type Decision = 'submit' | 'accept' | 'decline' | 'leave' | null
function ChallengeScreen() {
  const { id, mode: routeMode } = useLocalSearchParams<{ id: string; mode?: string }>()
  const mode: ChallengeMode = routeMode === 'live' ? 'live' : 'quiz'
  const { user } = useAuth(), account = useLearner(), router = useRouter()
  const [challenge, setChallenge] = useState<Challenge | null>(null), [questionIndex, setQuestionIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, QuestionResponse>>({})
  const [loading, setLoading] = useState(false), [working, setWorking] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<Decision>(null), [reviewOpen, setReviewOpen] = useState(false), [showSafety, setShowSafety] = useState(false), [reason, setReason] = useState('')
  const [now, setNow] = useState(Date.now())
  const [quizClock, setQuizClock] = useState<ChallengeTurn | null>(null)
  const quizClockRef = useRef<ChallengeTurn | null>(null), clockSignature = useRef(''), autoSubmitted = useRef(false)
  const request = useRef(0), busy = useRef(false), questionKey = useRef(''), scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const closed = Boolean(challenge && ['declined', 'expired', 'completed'].includes(challenge.status))
  const load = useCallback(async (background = false) => {
    if (!user || !id) return
    const version = ++request.current
    if (!background) setLoading(true)
    try { const result = await challengesApi.get(mode, id); if (version === request.current) { setChallenge(result); setError('') }; return result }
    catch (failure) { if (version === request.current) setError(failure instanceof Error ? failure.message : 'Could not load this challenge. Pull down to retry.') }
    finally { if (version === request.current) setLoading(false) }
  }, [user?.id, id, mode])
  useEffect(() => { request.current++; setChallenge(null); setAnswers({}); setQuestionIndex(0); setError(''); setNotice(''); setShowSafety(false); setReviewOpen(false); questionKey.current = ''; clockSignature.current = ''; quizClockRef.current = null; setQuizClock(null); autoSubmitted.current = false }, [id, mode])
  useFocusEffect(useCallback(() => {
    void load()
    const timer = !closed ? setInterval(() => { if (!busy.current && AppState.currentState === 'active') void load(true) }, mode === 'live' ? 1500 : 10000) : undefined
    const subscription = AppState.addEventListener('change', state => { if (state === 'active' && !busy.current) { setNow(Date.now()); void load(true) } })
    return () => { request.current++; if (timer) clearInterval(timer); subscription.remove() }
  }, [load, closed]))
  useEffect(() => {
    if (closed || mode === 'live' && challenge?.status !== 'accepted' || mode === 'quiz' && !quizClock) return
    const timer = setInterval(() => { if (AppState.currentState === 'active') setNow(Date.now()) }, 250)
    return () => clearInterval(timer)
  }, [mode, challenge?.status, Boolean(quizClock), closed])
  useEffect(() => {
    if (mode !== 'live') return
    const question = challenge?.questions?.[0], key = `${question?.id ?? ''}:${challenge?.question_deadline_at ?? ''}`
    if (key !== questionKey.current) { questionKey.current = key; setNow(Date.now()); setAnswers(question && challenge?.my_current_answer != null ? { [question.id]: challenge.my_current_answer } : {}) }
  }, [mode, challenge?.questions?.[0]?.id, challenge?.question_deadline_at, challenge?.my_current_answer])
  const questionSignature = (challenge?.questions ?? []).map(item => item.id).join(':')
  useEffect(() => {
    if (mode !== 'quiz' || !user || closed || challenge?.my_submitted || !questionSignature) return
    if (clockSignature.current !== questionSignature) {
      clockSignature.current = questionSignature
      const draft = restoreChallengeTurn(user.learner_id, id, questionSignature, Date.now())
      quizClockRef.current = draft.clock; setQuizClock(draft.clock); setAnswers(draft.answers)
      setQuestionIndex(Math.min(draft.clock.index, (challenge?.questions?.length ?? 1) - 1)); setNow(Date.now()); autoSubmitted.current = false
    }
  }, [mode, user?.learner_id, id, questionSignature, closed, challenge?.my_submitted])
  useEffect(() => {
    if (mode === 'quiz' && user && quizClock && questionSignature && !closed && !challenge?.my_submitted) saveChallengeTurn(user.learner_id, id, { signature: questionSignature, clock: quizClock, answers })
    if (user && (closed || challenge?.my_submitted)) clearChallengeTurn(user.learner_id, id)
  }, [mode, user?.learner_id, id, quizClock, questionSignature, answers, closed, challenge?.my_submitted])
  useEffect(() => {
    const count = challenge?.questions?.length ?? 0
    if (mode !== 'quiz' || !quizClock || !count || closed || challenge?.my_submitted || busy.current) return
    const next = elapsedChallengeTurn(quizClock, now, count)
    if (next !== quizClock) {
      quizClockRef.current = next; setQuizClock(next); setQuestionIndex(Math.min(next.index, count - 1))
      setNotice(next.index < count ? 'Time’s up. Moving to the next question.' : 'Time’s up. Submitting your saved answers.')
    }
  }, [mode, quizClock, now, questionSignature, closed, challenge?.my_submitted])
  const refreshAccount = account?.refresh
  useEffect(() => { if (closed) { setQuestionIndex(0); void refreshAccount?.() } }, [closed, refreshAccount])
  const leave = useCallback(() => {
    if (busy.current) return
    if (!closed && (mode === 'live' && challenge?.status === 'accepted' || !challenge?.my_submitted && (Object.keys(answers).length > 0 || Boolean(quizClock)))) setConfirm('leave')
    else router.replace({ pathname: '/challenges', params: { mode } })
  }, [closed, mode, challenge?.status, challenge?.my_submitted, answers, Boolean(quizClock), router])
  useFocusEffect(useCallback(() => { const subscription = BackHandler.addEventListener('hardwareBackPress', () => { leave(); return true }); return () => subscription.remove() }, [leave]))
  const act = async (operation: () => Promise<unknown>) => {
    if (busy.current) return
    busy.current = true; request.current++; setWorking(true); setError(''); setNotice('')
    try { await operation(); await load(true); await account?.refresh(); setConfirm(null) }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save. Your current answers are kept for retry.'); setConfirm(null) }
    finally { busy.current = false; setWorking(false) }
  }
  const submit = () => {
    if (mode === 'live' && (challenge?.status !== 'accepted' || challenge.waiting_for_opponent || !challenge.question_deadline_at)) return
    if (mode === 'live' && challenge?.question_deadline_at && new Date(challenge.question_deadline_at).getTime() <= Date.now()) { setNotice('Time’s up. Syncing the next question…'); void load(true); return }
    void act(async () => {
      if (!challenge) return
      if (mode === 'live') { const question = challenge.questions?.[0]; if (question && answers[question.id] !== undefined) setChallenge(await challengesApi.answer(id, question.id, answers[question.id])) }
      else setChallenge(await challengesApi.submit(id, answers))
    })
  }
  useEffect(() => {
    const count = challenge?.questions?.length ?? 0
    if (mode === 'quiz' && quizClock && count > 0 && quizClock.index >= count && !closed && !challenge?.my_submitted && !autoSubmitted.current) {
      autoSubmitted.current = true; submit()
    }
  }, [mode, quizClock?.index, questionSignature, closed, challenge?.my_submitted])
  const advanceQuiz = () => {
    if (busy.current || !quizClock || !challenge || quizClock.index >= (challenge.questions?.length ?? 0)) return
    if (Date.now() >= quizClock.deadline) { setNow(Date.now()); return }
    const index = quizClock.index + 1
    const next = { index, deadline: index >= (challenge.questions?.length ?? 0) ? Date.now() : Date.now() + CHALLENGE_QUESTION_MS }
    quizClockRef.current = next; setQuizClock(next); setQuestionIndex(Math.min(index, (challenge.questions?.length ?? 1) - 1)); setNow(Date.now()); setNotice('')
  }
  const questions = challenge?.questions ?? [], reviews = challenge?.review ?? []
  const question = mode === 'live' ? questions[0] : questions[questionIndex]
  const currentAnswer = question ? answers[question.id] ?? (mode === 'live' ? challenge?.my_current_answer ?? undefined : undefined) : undefined
  const unanswered = questions.filter(item => !answerComplete(item, answers[item.id])).length
  const deadline = mode === 'live' ? challenge?.question_deadline_at ? new Date(challenge.question_deadline_at).getTime() : null : quizClock?.deadline ?? null
  const turnEnded = mode === 'quiz' && Boolean(quizClock && quizClock.index >= questions.length)
  const seconds = turnEnded ? 0 : deadline != null ? Math.max(0, Math.min(10, Math.ceil((deadline - now) / 1000))) : null
  const canAnswer = !challenge?.my_submitted && (mode !== 'live' || !challenge?.my_current_answer_submitted) && !closed && (mode !== 'quiz' || Boolean(quizClock && quizClock.index === questionIndex && now < quizClock.deadline && !turnEnded))
  const playing = Boolean(question && !closed && (mode !== 'live' || challenge?.status === 'accepted' && !challenge.waiting_for_opponent && challenge.question_deadline_at))
  const move = (index: number) => { setQuestionIndex(index); scroll.current?.scrollTo({ y: 0, animated: false }) }
  const me = { name: account?.profile?.display_name || user?.display_name || 'You', avatar: account?.profile?.profile_key ? `/api/v1/learner-profiles/${account.profile.profile_key}/avatar` : undefined }
  const opponent = { name: challenge?.opponent.display_name ?? 'Your opponent' }
  const review = reviews[Math.min(questionIndex, Math.max(0, reviews.length - 1))]
  const title = challenge?.course_name ?? (mode === 'live' ? 'Live duel' : 'Quiz challenge')
  const outcomeTitle = challenge?.results?.outcome === 'won' ? 'Nice win!' : challenge?.results?.outcome === 'lost' ? 'Good challenge. Keep growing.' : challenge?.results?.outcome === 'tie' ? 'Evenly matched!' : challenge?.status === 'declined' ? 'Invitation declined' : 'This challenge has ended'
  const questionNumber = mode === 'live' ? (challenge?.current_question ?? 0) + 1 : questionIndex + 1
  const myStatus = closed && challenge?.results ? `${challenge.results.my_score} correct` : mode === 'live' && playing ? challenge?.my_current_answer_submitted ? 'Answered' : 'Thinking…' : 'You'
  const theirStatus = closed && challenge?.results ? `${challenge.results.opponent_score} correct` : mode === 'live' && playing ? challenge?.opponent_current_answer_submitted ? 'Answered' : 'Thinking…' : mode === 'quiz' && challenge?.direction === 'received' ? 'Turn complete' : undefined
  return <SafeAreaView style={c.safe} edges={['top', 'bottom', 'left', 'right']}>
    <ChallengeHeader title={title} subtitle={closed ? 'Challenge results' : mode === 'live' ? 'Live duel' : 'Quiz challenge · take turns'} onBack={leave}/>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><AccountRequired>
      {playing || reviewOpen ? <Matchup compact me={me} opponent={opponent} leftStatus={myStatus} rightStatus={theirStatus}/> : null}
      <ScrollView ref={scroll} contentContainerStyle={c.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { if (!busy.current) void load() }}/>}>
        {loading && !challenge ? <ActivityIndicator accessibilityLabel="Loading challenge" color={p.primary} style={{ marginTop: 40 }}/> : null}
        {error ? <><Text accessibilityRole="alert" style={c.error}>{error}</Text><ChallengeAction secondary label="Refresh challenge" onPress={() => void load()} disabled={working}/></> : null}
        {notice ? <View style={c.note}><Text accessibilityRole="alert" style={c.copy}>{notice}</Text></View> : null}
        {challenge ? <>
          {playing && question ? <>
            <View style={[c.row, { marginBottom: 7 }]}><Text style={[s.questionCount, c.grow]}>Question {questionNumber} of {challenge.question_count}</Text>{seconds != null ? <View accessible accessibilityRole="timer" accessibilityLabel={`${seconds} seconds remaining`} style={[s.timer, seconds <= 3 && s.timerUrgent]}><Text style={[s.timerText, seconds <= 3 && { color: '#BC644C' }]}>{seconds}s</Text></View> : <Text style={c.copy}>Syncing timer…</Text>}</View>
            <View accessible accessibilityRole="progressbar" accessibilityLabel="Challenge progress" accessibilityValue={{ min: 0, max: challenge.question_count, now: Math.min(questionNumber, challenge.question_count) }} style={s.track}><View style={[s.fill, { width: `${Math.min(100, questionNumber / Math.max(1, challenge.question_count) * 100)}%` }]}/></View>
            <Text style={[c.copy, { marginBottom: 7 }]}>10 seconds per question · Answers lock when you move on</Text>
            <View key={question.id} style={[c.card, { marginTop: 12 }]}><AssessmentQuestion raw={question} response={currentAnswer} onChange={response => { const clock = quizClockRef.current; if (mode === 'quiz' && (!clock || clock.index !== questionIndex || Date.now() >= clock.deadline)) return; setAnswers(old => ({ ...old, [question.id]: response })) }} disabled={working || !canAnswer || mode === 'live' && seconds === 0}/></View>
            {mode === 'live' && challenge.my_current_answer_submitted ? <View style={c.note}><Text style={s.waitingTitle}>Answer saved</Text><Text style={c.copy}>Waiting for your opponent or the timer. The next question appears automatically.</Text></View> : null}
            {mode === 'live' && challenge.opponent_current_answer_submitted && !challenge.my_current_answer_submitted ? <Text style={c.copy}>Your opponent has answered. Take your best shot.</Text> : null}
          </> : closed ? reviewOpen && review ? <>
            <Text style={c.sectionTitle}>Review your answers</Text><QuestionNavigator review ids={reviews.map(item => item.id)} current={questionIndex} onSelect={move}/>
            <View style={c.card}><Text style={[c.kicker, { color: review.is_correct ? p.success : '#B47B58' }]}>{review.is_correct ? 'CORRECT' : 'REVIEW THIS ONE'} · QUESTION {questionIndex + 1}</Text><AssessmentQuestion raw={review} response={review.my_answer ?? undefined} disabled onChange={() => undefined}/><Text style={s.answerLabel}>Your answer</Text><Text style={c.copy}>{readableAnswer(review, review.my_answer)}</Text>{review.correct_response !== undefined ? <><Text style={s.answerLabel}>Correct answer</Text><Text style={c.copy}>{readableAnswer(review, review.correct_response)}</Text></> : null}{review.explanation ? <View style={c.note}><Text style={c.copy}>{review.explanation}</Text></View> : null}{mode === 'quiz' && (challenge.status === 'completed' || challenge.status === 'expired') ? <AIHelp title="AI explanation" context={{ kind: 'challenge', challengeId: id, questionId: review.id }}/> : null}{review.xp_change != null ? <Text style={s.xp}>{review.xp_change > 0 ? '+' : ''}{review.xp_change} XP</Text> : null}</View>
          </> : <Reveal><View style={s.resultHeading}><View style={s.resultIcon}><Icon name={challenge.results?.outcome === 'won' ? 'trophy' : 'swords'} color="#B08C3F" size={30}/></View><Text style={s.resultTitle}>{outcomeTitle}</Text><Text style={s.resultSub}>{challenge.course_name}</Text></View><Matchup me={me} opponent={opponent} leftStatus={challenge.results ? `${challenge.results.my_score} correct` : undefined} rightStatus={challenge.results ? `${challenge.results.opponent_score} correct` : undefined}/>{challenge.results ? <View style={s.score}><Text style={s.scoreNumber}>{challenge.results.my_score} <Text style={s.scoreDivider}>:</Text> {challenge.results.opponent_score}</Text><Text style={c.copy}>Final score · {challenge.question_count} questions</Text>{challenge.xp_stake?.my_delta != null ? <Text style={[s.xp, challenge.xp_stake.my_delta < 0 && { color: '#B67B60' }]}>{challenge.xp_stake.my_delta === 0 ? 'No XP change' : `${challenge.xp_stake.my_delta > 0 ? '+' : ''}${challenge.xp_stake.my_delta} XP`} · {challenge.xp_stake.status}</Text> : null}</View> : <Text style={[c.copy, { textAlign: 'center' }]}>{challenge.status === 'declined' ? 'You can choose another learner whenever you’re ready.' : 'Start another challenge when you’re ready.'}</Text>}</Reveal> : <>
            <Matchup me={me} opponent={opponent}/>
            {challenge.status === 'pending' && challenge.direction === 'received' ? <View style={s.waiting}><Text style={s.waitingTitle}>You have been invited</Text><Text style={s.waitingCopy}>{mode === 'live' ? 'Ready for a live duel? Accepting joins the timed match.' : 'Your opponent has finished their turn. Accept to answer the same saved questions.'}</Text></View> : <View style={s.waiting}><Float><Explorer size={58}/></Float><Text style={s.waitingTitle}>{mode === 'live' ? challenge.waiting_for_opponent ? 'You’re ready. Waiting for your opponent…' : 'Your live invitation is on its way' : challenge.my_submitted ? 'Your turn is complete' : 'Waiting for the next step'}</Text><Text style={s.waitingCopy}>{mode === 'live' ? 'Keep this screen open. The duel starts automatically when both players join.' : 'Your answers are saved. We’ll update the result after your opponent finishes.'}</Text><ActivityIndicator color={p.primary} style={{ marginTop: 20 }}/></View>}
            {challenge.xp_stake ? <View style={c.note}><Text style={c.copy}>{mode === 'live' && challenge.xp_stake.per_question != null ? `${challenge.xp_stake.per_question} XP per question` : `${challenge.xp_stake.stake} XP stake`} · {challenge.xp_stake.status}</Text></View> : null}
            <Text style={s.expiry}>Invitation expires {new Date(challenge.expires_at).toLocaleString()}</Text>
          </>}
          <Pressable accessibilityRole="button" accessibilityLabel="Safety and support" accessibilityState={{ expanded: showSafety }} aria-expanded={showSafety} onPress={() => setShowSafety(value => !value)} style={s.safetyToggle}><Text style={s.safetyText}>{showSafety ? 'Hide safety options' : 'Safety and support'}</Text></Pressable>
          {showSafety ? <View style={c.card}><ChallengeAction secondary label={challenge.blocked_by_me ? 'Unblock learner' : 'Block learner'} disabled={working} onPress={() => void act(async () => { await challengesApi.block(id, !challenge.blocked_by_me); setNotice(challenge.blocked_by_me ? 'Learner unblocked.' : 'Learner blocked.') })}/><TextInput accessibilityLabel="Report reason" value={reason} onChangeText={setReason} placeholder="Describe the issue (5–1000 characters)" multiline maxLength={1000} style={s.report}/><ChallengeAction secondary label="Submit report" disabled={working || reason.trim().length < 5} onPress={() => void act(async () => { const result = await challengesApi.report(id, reason.trim()); setReason(''); setNotice(`Report received. Support ticket: ${result.ticket_id}`) })}/></View> : null}
        </> : !loading && !error ? <ChallengeEmpty title="Challenge unavailable" message="Return to Challenges to choose a course and find another player."/> : null}
      </ScrollView>
      {challenge ? <View style={c.footer}>
        {playing && question ? mode === 'live' ? <ChallengeAction label={challenge.my_current_answer_submitted ? 'Answer sent' : seconds === 0 ? 'Syncing next question…' : 'Check answer'} working={working} disabled={!canAnswer || seconds == null || seconds <= 0 || !supportsQuestion(question) || !answerComplete(question, currentAnswer)} onPress={submit}/> : <ChallengeAction label={turnEnded ? 'Retry submission' : questionIndex < questions.length - 1 ? 'Next question' : challenge.status === 'draft' ? 'Submit & send invitation' : 'Submit challenge answers'} working={working} disabled={!quizClock || questions.some(item => !supportsQuestion(item))} onPress={() => turnEnded ? submit() : advanceQuiz()}/> : closed ? reviewOpen ? <><View style={s.buttons}><View style={c.grow}><ChallengeAction secondary label="Previous result" disabled={questionIndex === 0} onPress={() => move(questionIndex - 1)}/></View><View style={c.grow}><ChallengeAction label="Next result" disabled={questionIndex >= reviews.length - 1} onPress={() => move(questionIndex + 1)}/></View></View><Pressable accessibilityRole="button" onPress={() => { setReviewOpen(false); move(0) }} style={s.textAction}><Text style={s.textActionLabel}>Back to result</Text></Pressable></> : <>{reviews.length ? <ChallengeAction label="Review questions" onPress={() => { setReviewOpen(true); move(0) }}/> : null}<ChallengeAction label="Back to challenges" secondary={reviews.length > 0} onPress={leave}/></> : challenge.status === 'pending' && challenge.direction === 'received' ? <><ChallengeAction label="Accept invitation" working={working} onPress={() => setConfirm('accept')}/><Pressable accessibilityRole="button" disabled={working} onPress={() => setConfirm('decline')} style={s.textAction}><Text style={s.textActionLabel}>Decline invitation</Text></Pressable></> : <ChallengeAction secondary label="Refresh status" working={loading} onPress={() => void load()}/>}
      </View> : null}
    </AccountRequired></KeyboardAvoidingView>
    <ConfirmDialog visible={confirm !== null} working={working} title={confirm === 'leave' ? mode === 'live' ? 'Leave the live screen?' : 'Leave your turn?' : confirm === 'submit' ? 'Submit challenge answers?' : confirm === 'accept' ? 'Accept this challenge?' : 'Decline this challenge?'} message={confirm === 'leave' ? mode === 'live' ? 'The live timer keeps running. Reopen this match from your invitations to continue.' : 'Your 10-second question timers keep running while you are away. Your current selections stay in this app session.' : confirm === 'submit' ? `${unanswered ? `${unanswered} unanswered question(s) will be graded incorrect. ` : ''}${challenge?.status === 'draft' ? 'Your answers will be saved and the invitation sent.' : 'Your saved answers cannot be changed after submission.'}` : confirm === 'accept' ? mode === 'live' ? 'The live timer starts when both players have entered. Answer XP is settled by Cloud Learning.' : 'Any required XP is reserved until the challenge is settled.' : 'Your opponent will see that the invitation was declined.'} confirmLabel={confirm === 'leave' ? 'Leave screen' : confirm === 'submit' ? 'Submit answers' : confirm === 'accept' ? 'Accept challenge' : 'Decline challenge'} onCancel={() => setConfirm(null)} onConfirm={() => { if (confirm === 'leave') { setConfirm(null); router.replace({ pathname: '/challenges', params: { mode } }) } else if (confirm === 'submit') submit(); else if (confirm) void act(async () => setChallenge(await challengesApi.decide(mode, id, confirm))) }}/>
  </SafeAreaView>
}
const s = StyleSheet.create({ questionCount: { color: '#527390', fontSize: 13, fontWeight: '700' }, timer: { borderRadius: 12, minWidth: 55, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#E6F3FC', alignItems: 'center' }, timerUrgent: { backgroundColor: '#FCEDDF' }, timerText: { color: '#328DC9', fontSize: 16, fontWeight: '700' }, track: { height: 5, borderRadius: 4, backgroundColor: '#E3EBF3', overflow: 'hidden', marginBottom: 9 }, fill: { height: '100%', backgroundColor: p.primary, borderRadius: 4 }, waiting: { alignItems: 'center', paddingVertical: 15 }, waitingTitle: { color: p.ink, fontSize: 19, lineHeight: 27, fontWeight: '700', textAlign: 'center' }, waitingCopy: { color: p.muted, fontSize: 13, lineHeight: 22, textAlign: 'center', marginTop: 10 }, expiry: { fontSize: 10, lineHeight: 17, color: '#8F9EB0', textAlign: 'center', marginTop: 17 }, buttons: { flexDirection: 'row', gap: 10 }, resultHeading: { alignItems: 'center', gap: 11, paddingTop: 10 }, resultIcon: { width: 66, height: 66, borderRadius: 23, backgroundColor: '#FFF3D9', alignItems: 'center', justifyContent: 'center' }, resultTitle: { color: p.ink, fontSize: 24, lineHeight: 32, fontWeight: '700', textAlign: 'center' }, resultSub: { color: p.muted, fontSize: 12, textAlign: 'center' }, score: { alignItems: 'center', padding: 20, borderRadius: 20, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: p.border }, scoreNumber: { color: '#2D658D', fontSize: 38, fontWeight: '700', letterSpacing: 2 }, scoreDivider: { color: '#A6BDCF' }, xp: { color: '#3A9476', fontSize: 14, fontWeight: '700', marginTop: 13 }, answerLabel: { color: p.ink, fontSize: 12, fontWeight: '700', marginTop: 18 }, safetyToggle: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 18 }, safetyText: { color: '#9BA8B8', fontSize: 10 }, report: { color: p.ink, fontSize: 13, lineHeight: 21, borderWidth: 1, borderColor: p.border, borderRadius: 12, padding: 12, minHeight: 90, marginVertical: 14 }, textAction: { minHeight: 42, alignItems: 'center', justifyContent: 'center' }, textActionLabel: { color: '#7E91A6', fontSize: 12, fontWeight: '600' } })
export default accountScoped(ChallengeScreen)
