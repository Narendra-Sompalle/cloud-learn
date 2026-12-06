import PageIntro from './adventure/PageIntro'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Award, BookOpen, CheckCircle2, ChevronRight, Clock3, Flag, GraduationCap, History, ListChecks, Maximize2, Monitor, RotateCcw, Search, Video } from 'lucide-react'
import { certificateFromFinalExam, checkpointExam, examDraftKey, getExamQuestionBank, getPracticeExams, getPracticeHistory, getPracticeReview, startFinalExam, startPracticeAttempt, submitFinalExamAttempt, submitPracticeAttempt } from './service'
import { api } from './api'
import { summarizeSubtest } from './practiceHistory'
import AssessmentExplanation from './AssessmentExplanation'
import { assessmentHistoryLink, assessmentUpgradeLink, explainAssessmentQuestion } from './assessmentReview'
import ExamSubmitConfirmation, { questionHasCompleteAnswer } from './ExamSubmitConfirmation'
import { ExamCameraPreview, useExamCamera } from './ExamCamera'
import { CourseCompletionActions } from './LearnerFeatures'
import { isInlineDropdown, formatExamPrompt, isQuestionRenderable, normalizeBankQuestion, rendererKind, unavailableQuestionReason } from './questionBank'
import './questionBank.css'
import type { Certification, CourseCertificate, PracticeAnswer, PracticeAnswerResult, PracticeAttempt, PracticeExam, PracticeQuestion, PracticeTestResult, PracticeTestHistoryItem, Provider } from './types'

type BackendProgress = { topic_status: Record<string, string>; paths: { path_id: string }[] }
type ExamSubtest = { testNumber: number; offset: number; questionCount: number }
type PracticeSelection = { mode: 'learning'; path: Certification } | { mode: 'exam'; exam: PracticeExam; subtest?: ExamSubtest }
export type QuestionResponse = string | string[] | Record<string, string | string[]>
const providerName = (id: string, displayName?: string): Provider => {
  if (displayName?.trim()) return displayName.trim()
  const value = id.toLowerCase()
  if (value.includes('aws')) return 'AWS'
  if (value.includes('azure') || value.includes('microsoft')) return 'Microsoft Azure'
  if (value.includes('google') || value.includes('gcp')) return 'Google Cloud'
  return id
}
const providerBadge = (provider: Provider) => provider === 'Microsoft Azure' ? 'Az' : provider === 'Google Cloud' ? 'G' : provider === 'AWS' ? 'aws' : provider.trim().slice(0, 2).toUpperCase()
const dateLabel = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
const remainingTimeLabel = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
const sectionStatusLabel = (status: string) => status === 'mastered' ? 'Complete' : status === 'needs_review' ? 'Review' : status === 'learning' ? 'In progress' : 'Not started'
const isAi900Exam = (exam: PracticeExam) => /AI\s*-?\s*900|AI\s+Fundamentals/i.test(`${exam.exam_code} ${exam.name}`)
const isRetiredExam = (exam: PracticeExam) => String(exam.status ?? exam.availability).toLowerCase() === 'retired' || (isAi900Exam(exam) && exam.availability !== 'available')
function makeExamSubtests(total: number, size = 50): ExamSubtest[] {
  const testCount = Math.max(1, Math.floor(total / size))
  return Array.from({ length: testCount }, (_, index) => {
    const offset = index * size
    const questionCount = index === testCount - 1 ? total - offset : size
    return { testNumber: index + 1, offset, questionCount }
  })
}

function collectAnswers(attempt: PracticeAttempt, answers: Record<string, QuestionResponse>): PracticeAnswer[] {
  return attempt.questions.flatMap<PracticeAnswer>(question => {
    const response = answers[question.id]
    if (typeof response === 'string' && response) return [{ question_id: question.id, selected_option_id: response }]
    if (Array.isArray(response) && response.length) return [{ question_id: question.id, selected_option_ids: response }]
    if (response && typeof response === 'object' && !Array.isArray(response) &&
      Object.values(response).some(value => value.length > 0)) return [{ question_id: question.id, response }]
    return []
  })
}

export default function PracticeTestSection({ catalog, learnerId: authenticatedLearnerId, finalExamPath, onCertificateIssued, onViewCertificates, onBackToCourse, online, premiumActive, onAiUsageChanged, onExamFocus }: { catalog: Certification[]; learnerId: string; online: boolean; premiumActive?: boolean; onAiUsageChanged: () => void; onExamFocus?: (focused: boolean) => void; finalExamPath: Certification | null; onCertificateIssued: (certificate: CourseCertificate) => Promise<void>; onViewCertificates: () => void; onBackToCourse: (pathId?: string) => void }) {
  const [exams, setExams] = useState<PracticeExam[]>([])
  const [subtestExam, setSubtestExam] = useState<PracticeExam | null>(null)
  const [history, setHistory] = useState<PracticeTestHistoryItem[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [historyRefresh, setHistoryRefresh] = useState(0)
  const [loadingExams, setLoadingExams] = useState(true)
  const [examError, setExamError] = useState('')
  const [examSearch, setExamSearch] = useState('')
  const [examProvider, setExamProvider] = useState<Provider>('AWS')
  const [attempt, setAttempt] = useState<PracticeAttempt | null>(null)
  const [setupSelection, setSetupSelection] = useState<PracticeSelection | null>(null)
  const { stream: cameraStream, requesting: cameraRequesting, error: cameraError, start: enableCamera, stop: stopCamera } = useExamCamera()
  const [monitorChecked, setMonitorChecked] = useState(false)
  const [monitorCheckMessage, setMonitorCheckMessage] = useState('')
  const [fullscreenChecked, setFullscreenChecked] = useState(false)
  const [fullscreenLost, setFullscreenLost] = useState(false)
  const [attemptEnded, setAttemptEnded] = useState(false)
  const [setupError, setSetupError] = useState('')
  const [remainingSeconds, setRemainingSeconds] = useState(0)
  const [showQuestionReview, setShowQuestionReview] = useState(false)
  const [lastSelection, setLastSelection] = useState<PracticeSelection | null>(null)
  const [answers, setAnswers] = useState<Record<string, QuestionResponse>>({})
  const [reviewQuestions, setReviewQuestions] = useState<string[]>([])
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [index, setIndex] = useState(0)
  const [result, setResult] = useState<PracticeTestResult | null>(null)
  const [bankReviewOnly, setBankReviewOnly] = useState(false)
  const [bankReviewMessage, setBankReviewMessage] = useState('')
  const [working, setWorking] = useState(false)
  const submissionInFlight = useRef(false)
  const answersRef = useRef(answers)
  const controlsRef = useRef<HTMLDivElement>(null)
  const questionContentRef = useRef<HTMLDivElement>(null)
  const interruptExam = useRef(() => {})
  const retrySubmission = useRef(() => {})
  const queueCheckpoint = useRef(() => {})
  answersRef.current = answers
  const [error, setError] = useState('')
  const [testTitle, setTestTitle] = useState('')
  const [learnerId, setLearnerId] = useState('')
  const [finalExamActive, setFinalExamActive] = useState(false)
  const [issuedCertificate, setIssuedCertificate] = useState<CourseCertificate | null>(null)
  const [backendProgress, setBackendProgress] = useState<BackendProgress | null>(null)
  const [sectionProgress, setSectionProgress] = useState<{ id: string; title: string; status: string }[]>([])
  const finalExamPassed = result?.passed === true
  const examHistory = (premiumActive ? history : []).filter(row => row.exam_id === subtestExam?.id)
  const olderTestVersions = subtestExam ? examHistory.filter(row => !makeExamSubtests(subtestExam.question_count ?? 0).some(test => test.offset === row.question_offset && test.questionCount === row.total_questions)) : []
  useEffect(() => {
    if (!subtestExam || !premiumActive) {
      setHistory([]); setHistoryError(''); setHistoryLoading(false)
      return
    }
    let cancelled = false
    setHistory([]); setHistoryLoading(true); setHistoryError('')
    void getPracticeHistory(authenticatedLearnerId, subtestExam.id).then(rows => {
      if (!cancelled) setHistory(rows)
    }).catch(reason => {
      if (!cancelled) setHistoryError(reason instanceof Error ? reason.message : 'Could not load your test history.')
    }).finally(() => { if (!cancelled) setHistoryLoading(false) })
    return () => { cancelled = true }
  }, [authenticatedLearnerId, subtestExam?.id, result?.attempt_id, historyRefresh, premiumActive])
  const attemptDraftKey = examDraftKey(authenticatedLearnerId)
  const activeExam = Boolean(attempt?.id && !result && !bankReviewOnly)
  const examFocused = Boolean(setupSelection || (attempt && !result))
  const showCamera = activeExam && !attemptEnded && (attempt?.mode === 'exam' || finalExamActive)
  useEffect(() => {
    if (!setupSelection && !showCamera) stopCamera()
  }, [setupSelection, showCamera, stopCamera])
  useLayoutEffect(() => {
    onExamFocus?.(examFocused)
    return () => onExamFocus?.(false)
  }, [examFocused, onExamFocus])
  useLayoutEffect(() => {
    if (controlsRef.current) controlsRef.current.inert = attemptEnded || confirmSubmit
  }, [attempt, attemptEnded, confirmSubmit])

  const persistDraft = (responses: typeof answers, ended: boolean) => {
    if (!attempt?.id || result || bankReviewOnly) return
    try {
      localStorage.setItem(attemptDraftKey, JSON.stringify({ ended, attempt, answers: responses, finalExamActive, testTitle, lastSelection }))
    } catch { /* Server checkpoints still protect answers if browser storage is unavailable. */ }
  }
  useEffect(() => {
    if (attempt || result || !authenticatedLearnerId) return
    try {
      const saved = localStorage.getItem(attemptDraftKey)
      if (!saved) return
      const draft = JSON.parse(saved) as { ended?: boolean; attempt?: PracticeAttempt; answers?: Record<string, QuestionResponse>; finalExamActive?: boolean; testTitle?: string; lastSelection?: PracticeSelection | null }
      if (!draft.attempt?.id) return
      setAttempt(draft.attempt); setAnswers(draft.answers ?? {}); setFinalExamActive(Boolean(draft.finalExamActive))
      setTestTitle(draft.testTitle ?? 'Practice exam'); setLastSelection(draft.lastSelection ?? null)
      setLearnerId(authenticatedLearnerId); setRemainingSeconds(0); setFullscreenLost(true); setAttemptEnded(true)
    } catch { /* Browser storage may be unavailable. */ }
  }, [attemptDraftKey, authenticatedLearnerId, attempt, result])
  useEffect(() => {
    persistDraft(answers, attemptEnded)
  }, [attemptDraftKey, attempt, result, answers, finalExamActive, testTitle, lastSelection, attemptEnded, bankReviewOnly])

  const openSavedAttempt = async (saved: PracticeTestHistoryItem, subtest: ExamSubtest) => {
    if (!subtestExam) return
    setWorking(true); setError('')
    try {
      const review = await getPracticeReview(authenticatedLearnerId, saved.id)
      setAttempt(review); setResult(review.result); setLearnerId(authenticatedLearnerId)
      setLastSelection({ mode: 'exam', exam: subtestExam, subtest })
      setTestTitle(`${subtestExam.name} · Test ${subtest.testNumber}`)
      setFinalExamActive(false); setIssuedCertificate(null); setFullscreenLost(false)
      setSetupSelection(null); setBankReviewOnly(false); setAnswers({})
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load your saved results.') }
    finally { setWorking(false) }
  }
  const preparePath = lastSelection?.mode === 'learning'
    ? lastSelection.path
    : lastSelection?.mode === 'exam'
      ? catalog.find(path => path.credentials?.some(credential => String(credential.code ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase() === lastSelection.exam.exam_code.replace(/[^a-z0-9]/gi, '').toLowerCase()) || path.name.trim().toLowerCase() === lastSelection.exam.name.trim().toLowerCase()) ?? null
      : null
  const availableExams = useMemo(() => exams.filter(exam =>
    (exam.availability === 'available' || isAi900Exam(exam)) &&
    (exam.question_bank_available !== false || isAi900Exam(exam)) &&
    exam.question_count !== 0
  ), [exams])
  const examProviders: Provider[] = [...new Set(availableExams.map(exam => providerName(exam.provider_id, exam.provider_name)))].sort((a, b) => a.localeCompare(b))
  useEffect(() => {
    if (examProviders.length && !examProviders.includes(examProvider)) setExamProvider(examProviders[0])
  }, [exams, examProvider])

  const loadLearnerProgress = async () => {
    try { setBackendProgress(await api.progress(authenticatedLearnerId) as BackendProgress) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load your course progress.') }
  }

  const loadExams = async () => {
    setLoadingExams(true); setExamError('')
    try {
      const [allExams, azureExams] = await Promise.all([getPracticeExams(), getPracticeExams('azure')])
      const merged = new Map(allExams.map(exam => [exam.id, exam]))
      azureExams.forEach(exam => merged.set(exam.id, exam))
      setExams([...merged.values()])
    } catch (reason) { setExamError(reason instanceof Error ? reason.message : 'Could not load exams.') }
    finally { setLoadingExams(false) }
  }
  useEffect(() => {
    const refreshExams = () => { void loadExams() }
    void loadExams()
    window.addEventListener('cloudpath:content-updated', refreshExams)
    window.addEventListener('focus', refreshExams)
    return () => {
      window.removeEventListener('cloudpath:content-updated', refreshExams)
      window.removeEventListener('focus', refreshExams)
    }
  }, [])
  useEffect(() => {
    const selectedExam = subtestExam ??
      (lastSelection?.mode === 'exam' ? lastSelection.exam : null) ??
      (setupSelection?.mode === 'exam' ? setupSelection.exam : null)
    if (activeExam || loadingExams || !selectedExam || exams.some(exam => exam.id === selectedExam.id)) return
    setSubtestExam(null)
    setHistory([])
    setAttempt(null)
    setResult(null)
    setLastSelection(null)
    setSetupSelection(null)
    localStorage.removeItem(attemptDraftKey)
    setError(`${selectedExam.name} is no longer available for practice.`)
  }, [activeExam, exams, loadingExams, subtestExam, lastSelection, setupSelection])
  useEffect(() => { if (finalExamPath) void loadLearnerProgress() }, [authenticatedLearnerId, finalExamPath?.id])
  useEffect(() => {
    const updateFullscreen = () => {
      const active = document.fullscreenElement !== null
      setFullscreenChecked(active)
      if (!active) interruptExam.current()
    }
    document.addEventListener('fullscreenchange', updateFullscreen)
    return () => document.removeEventListener('fullscreenchange', updateFullscreen)
  }, [])
  useEffect(() => {
    if (!activeExam || !attempt) return
    const warnBeforeExit = (event: BeforeUnloadEvent) => {
      if (submissionInFlight.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    const submitOnPageClose = () => {
      const responses = answersRef.current
      persistDraft(responses, true)
      if (submissionInFlight.current || !navigator.onLine) return
      const send = finalExamActive ? submitFinalExamAttempt : submitPracticeAttempt
      void send(attempt.id, collectAnswers(attempt, responses), true).catch(() => undefined)
    }
    const away = () => { if (document.visibilityState === 'hidden') interruptExam.current() }
    let focusCheck = 0
    const lostFocus = () => {
      window.clearTimeout(focusCheck)
      focusCheck = window.setTimeout(() => { if (!document.hasFocus()) interruptExam.current() }, 100)
    }
    const interrupt = () => interruptExam.current()
    document.addEventListener('visibilitychange', away)
    window.addEventListener('blur', lostFocus)
    window.addEventListener('beforeunload', warnBeforeExit)
    window.addEventListener('pagehide', submitOnPageClose)
    window.addEventListener('offline', interrupt)
    window.addEventListener('cloudpath:exam-navigation', interrupt)
    return () => {
      document.removeEventListener('visibilitychange', away)
      window.removeEventListener('blur', lostFocus)
      window.removeEventListener('beforeunload', warnBeforeExit)
      window.removeEventListener('pagehide', submitOnPageClose)
      window.removeEventListener('offline', interrupt)
      window.removeEventListener('cloudpath:exam-navigation', interrupt)
      window.clearTimeout(focusCheck)
    }
  }, [activeExam, attempt, finalExamActive, testTitle, lastSelection])
  useEffect(() => {
    if (activeExam && !online) interruptExam.current()
  }, [activeExam, online])
  useEffect(() => {
    if (!activeExam || !attemptEnded || !online) return
    retrySubmission.current()
    const timer = window.setInterval(() => retrySubmission.current(), 5000)
    return () => window.clearInterval(timer)
  }, [activeExam, attemptEnded, online])
  useEffect(() => {
    if (!attempt?.supervised || !activeExam || attemptEnded || !online) return
    let stopped = false
    let sending = false
    let queued = false
    let debounce = 0
    async function save() {
      if (stopped || !attempt) return
      if (sending) { queued = true; return }
      sending = true
      try {
        const checkpoint = await checkpointExam(attempt.id, finalExamActive, collectAnswers(attempt, answersRef.current))
        if (!stopped && !checkpoint.accepting_answers) interruptExam.current()
      } catch {
        if (!stopped) interruptExam.current()
      } finally {
        sending = false
        if (queued) { queued = false; void save() }
      }
    }
    queueCheckpoint.current = () => {
      window.clearTimeout(debounce)
      debounce = window.setTimeout(() => void save(), 150)
    }
    void save()
    const heartbeat = window.setInterval(() => void save(), 10000)
    return () => {
      stopped = true
      queueCheckpoint.current = () => {}
      window.clearTimeout(debounce)
      window.clearInterval(heartbeat)
    }
  }, [attempt, activeExam, attemptEnded, online, finalExamActive])
  useEffect(() => {
    if (!finalExamPath || !backendProgress) return
    let cancelled = false
    void api.path(finalExamPath.id).then(course => {
      const topics = Array.isArray(course.topics) ? course.topics as { id: string; title: string; is_required?: boolean }[] : []
      const requiredTopics = topics.length ? topics.filter(topic => topic.is_required !== false) : finalExamPath.topics.map(topic => ({ id: topic.id, title: topic.title, is_required: true }))
      const statuses = requiredTopics.map(topic => ({ id: topic.id, title: topic.title, status: backendProgress.topic_status[`${finalExamPath.id}:${topic.id}`] ?? 'not_started' }))
      if (!cancelled) setSectionProgress(statuses)
    }).catch(() => { if (!cancelled) setSectionProgress([]) })
    return () => { cancelled = true }
  }, [finalExamPath, backendProgress])

  const visibleExams = useMemo(() => availableExams.filter(exam => {
    if (providerName(exam.provider_id, exam.provider_name) !== examProvider) return false
    const fields = `${exam.name} ${exam.provider_id} ${exam.level} ${exam.exam_code}`.toLowerCase()
    const raw = examSearch.trim().toLowerCase()
    const normalized = raw.replace(/[^a-z0-9]/g, '')
    return !raw || fields.includes(raw) || fields.replace(/[^a-z0-9]/g, '').includes(normalized)
  }), [availableExams, examProvider, examSearch])
  const current = attempt?.questions[index]
  const cameraChecked = cameraStream?.getVideoTracks().some(track => track.readyState === 'live') === true
  const setupChecksPassed = cameraChecked && monitorChecked && fullscreenChecked
  const begin = async (mode: 'learning' | 'exam', selection: { path: Certification } | { exam: PracticeExam; subtest?: ExamSubtest }) => {
    setWorking(true); setError(''); setBankReviewOnly(false); setBankReviewMessage('')
    setLastSelection(mode === 'learning' ? { mode, path: (selection as { path: Certification }).path } : { mode, exam: (selection as { exam: PracticeExam }).exam, subtest: (selection as { subtest?: ExamSubtest }).subtest })
    try {
      const learnerId = authenticatedLearnerId
      setLearnerId(learnerId)
      const isFinalExam = !!finalExamPath && mode === 'learning' && (selection as { path: Certification }).path.id === finalExamPath.id
      setFinalExamActive(isFinalExam)
      setIssuedCertificate(null)
      let ai900Bank: PracticeQuestion[] | null = null
      if (mode === 'exam') {
        const selectedExam = (selection as { exam: PracticeExam }).exam
        if (isAi900Exam(selectedExam)) {
          ai900Bank = await getExamQuestionBank(selectedExam.id)
          if (!ai900Bank.length) {
            setError('The AI-900 question bank is empty. No published practice questions are available yet.')
            return
          }
        }
      }
      if (isFinalExam) {
        const pathId = (selection as { path: Certification }).path.id
        const [savedProgress, course] = await Promise.all([api.progress(learnerId, pathId), api.path(pathId)])
        const savedPaths = Array.isArray(savedProgress.paths) ? savedProgress.paths as { path_id: string }[] : []
        if (!savedPaths.some(item => item.path_id === pathId)) {
          setSectionProgress([])
          setError('Choose this learning path and save your progress before starting its final exam.')
          return
        }
        const topics = Array.isArray(course.topics) ? course.topics as { id: string; title: string; is_required?: boolean }[] : []
        const requiredTopics = topics.length ? topics.filter(topic => topic.is_required !== false) : (selection as { path: Certification }).path.topics.map(topic => ({ id: topic.id, title: topic.title, is_required: true }))
        const statuses = requiredTopics.map(topic => ({ id: topic.id, title: topic.title, status: (savedProgress.topic_status as Record<string, string> | undefined)?.[`${pathId}:${topic.id}`] ?? 'not_started' }))
        setSectionProgress(statuses)
        if (statuses.some(section => section.status !== 'mastered')) {
          setError('Complete each required section below to unlock the final exam.')
          return
        }
      }
      const selectedExam = mode === 'exam' ? (selection as { exam: PracticeExam }).exam : null
      const subtest = mode === 'exam' ? (selection as { subtest?: ExamSubtest }).subtest : undefined
      const questionCount = subtest?.questionCount ?? ai900Bank?.length ?? selectedExam?.question_count ?? 10
      const request = mode === 'learning'
        ? { mode, learning_path_id: (selection as { path: Certification }).path.id, question_count: 10 } as const
        : { mode, exam_id: (selection as { exam: PracticeExam }).exam.id, question_count: questionCount, question_offset: subtest?.offset ?? 0 } as const
      let nextAttempt: PracticeAttempt
      let reviewOnlyMessage = ''
      try {
        if (isFinalExam) {
          nextAttempt = await startFinalExam(learnerId, (selection as { path: Certification }).path.id, request.question_count)
        } else {
          try { nextAttempt = await startPracticeAttempt(learnerId, { ...request, supervised: true }) }
          catch (reason) {
            const available = mode === 'exam' && reason instanceof Error ? Number(reason.message.match(/Only (\d+) eligible questions are available/i)?.[1] ?? 0) : 0
            if (!available || available >= request.question_count || (request.mode === 'exam' && request.question_offset + available > (selectedExam?.question_count ?? available))) throw reason
            nextAttempt = await startPracticeAttempt(learnerId, { ...request, question_count: available, supervised: true })
          }
        }
        if (ai900Bank) {
          const bankById = new Map(ai900Bank.map(question => [question.id, question]))
          const matched = nextAttempt.questions.map(question => bankById.get(question.id))
          if (!matched.length || matched.some(question => !question)) throw new Error('The practice attempt did not match the published question bank.')
          nextAttempt = { ...nextAttempt, total_questions: matched.length, questions: matched as PracticeQuestion[] }
        } else nextAttempt = { ...nextAttempt, questions: nextAttempt.questions.map(normalizeBankQuestion) }
      } catch (reason) {
        if (!ai900Bank?.length) throw reason
        const bankSlice = subtest ? ai900Bank.slice(subtest.offset, subtest.offset + subtest.questionCount) : ai900Bank
        nextAttempt = { id: '', mode: 'exam', status: 'review_only', question_set_id: null, total_questions: bankSlice.length, questions: bankSlice }
        reviewOnlyMessage = reason instanceof Error ? reason.message : 'The backend could not create a practice attempt.'
      }
      const ended = !reviewOnlyMessage && ((isFinalExam || mode === 'exam') && !document.fullscreenElement || !navigator.onLine || document.hidden)
      setAttempt({ ...nextAttempt, supervised: !reviewOnlyMessage }); setRemainingSeconds(nextAttempt.questions.length * 60); setFullscreenLost(ended); setAttemptEnded(ended); setShowQuestionReview(false); setAnswers({}); setReviewQuestions([]); setConfirmSubmit(false); setIndex(0); setResult(null)
      setBankReviewOnly(Boolean(reviewOnlyMessage))
      setBankReviewMessage(reviewOnlyMessage ? `Questions loaded. Answer submission is unavailable because the backend could not start an attempt: ${reviewOnlyMessage}` : '')
      setTestTitle(mode === 'exam' ? `${(selection as { exam: PracticeExam }).exam.name}${subtest ? ` · Test ${subtest.testNumber}` : ''}` : (selection as { path: Certification }).path.name)
      return true
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not start this practice test.') }
    finally { setWorking(false) }
  }
  const requestBegin = (mode: 'learning' | 'exam', selection: { path: Certification } | { exam: PracticeExam; subtest?: ExamSubtest }) => {
    const isFinalExam = mode === 'learning' && finalExamPath?.id === (selection as { path: Certification }).path.id
    if (mode === 'exam' || isFinalExam) {
      setSetupSelection(mode === 'exam'
        ? { mode, exam: (selection as { exam: PracticeExam }).exam, subtest: (selection as { subtest?: ExamSubtest }).subtest }
        : { mode: 'learning', path: (selection as { path: Certification }).path })
      stopCamera(); setMonitorChecked(false); setMonitorCheckMessage(''); setFullscreenChecked(document.fullscreenElement !== null); setFullscreenLost(false); setSetupError(''); setError('')
      return
    }
    void begin(mode, selection)
  }
  const checkMonitors = async () => {
    setSetupError(''); setMonitorChecked(false); setMonitorCheckMessage('')
    try {
      const screenApi = window as Window & { getScreenDetails?: () => Promise<{ screens: unknown[] }> }
      if (screenApi.getScreenDetails) {
        const details = await screenApi.getScreenDetails()
        if (details.screens.length > 1) {
          setMonitorCheckMessage(`${details.screens.length} displays detected. Disconnect or disable extra displays, then check again.`)
          return
        }
        setMonitorChecked(true); setMonitorCheckMessage('One display detected.')
        return
      }
      const extended = (window.screen as Screen & { isExtended?: boolean }).isExtended
      if (typeof extended === 'boolean') {
        if (extended) { setMonitorCheckMessage('More than one display is active. Disconnect or disable extra displays, then check again.'); return }
        setMonitorChecked(true); setMonitorCheckMessage('One display detected.')
        return
      }
      setMonitorCheckMessage('This browser cannot verify connected displays. Use a current version of Chrome or Edge and allow display detection.')
    } catch (reason) {
      setSetupError(reason instanceof Error ? reason.message : 'Display check was not allowed. Review your browser permission and try again.')
    }
  }
  const enterFullscreen = async () => {
    setSetupError(''); setFullscreenChecked(false)
    try {
      if (!document.documentElement.requestFullscreen) throw new Error('Fullscreen is unavailable in this browser.')
      await document.documentElement.requestFullscreen()
      setFullscreenChecked(document.fullscreenElement !== null)
    } catch (reason) {
      setFullscreenChecked(false)
      setSetupError(reason instanceof Error ? reason.message : 'Could not enter fullscreen. Try again from the button.')
    }
  }
  const startAfterSetup = async () => {
    if (!setupSelection || !setupChecksPassed || !cameraStream?.getVideoTracks().some(track => track.readyState === 'live') || !document.fullscreenElement || !online || working) return
    const started = await begin(setupSelection.mode, setupSelection.mode === 'exam'
      ? { exam: setupSelection.exam, subtest: setupSelection.subtest }
      : { path: setupSelection.path })
    setSetupSelection(null)
    if (!started && document.fullscreenElement) void document.exitFullscreen()
  }
  const cancelSetup = () => {
    stopCamera()
    setSetupSelection(null)
    if (document.fullscreenElement) void document.exitFullscreen()
  }
  const leaveAttempt = () => { setAttempt(null); setSubtestExam(null); setSetupSelection(null); setRemainingSeconds(0); setFullscreenLost(false); setShowQuestionReview(false); setAnswers({}); setReviewQuestions([]); setConfirmSubmit(false); setIndex(0); setResult(null); setError(''); setFinalExamActive(false); setIssuedCertificate(null); setBankReviewOnly(false); setBankReviewMessage(''); if (document.fullscreenElement) void document.exitFullscreen() }
  const backToTests = () => { const exam = lastSelection?.mode === 'exam' ? lastSelection.exam : null; leaveAttempt(); setSubtestExam(exam) }
  const setCurrentResponse = (response: QuestionResponse) => {
    if (!current || attemptEnded) return
    const updated = { ...answersRef.current, [current.id]: response }
    answersRef.current = updated
    persistDraft(updated, false)
    setAnswers(updated)
    queueCheckpoint.current()
  }
  const hasResponse = (response: QuestionResponse | undefined) => Array.isArray(response) ? response.length > 0 : typeof response === 'string' ? !!response : !!response && Object.values(response).some(value => Array.isArray(value) ? value.length > 0 : !!value)
  const goToQuestion = (position: number) => {
    setError('')
    setIndex(position)
    setShowQuestionReview(false)
    if (questionContentRef.current) questionContentRef.current.scrollTop = 0
  }
  const submit = async (timeExpired = false, confirmed = false) => {
    if (!attempt || result || submissionInFlight.current) return
    if (bankReviewOnly) { setError(bankReviewMessage); return }
    if (!timeExpired && !confirmed) { setError(''); setConfirmSubmit(true); return }
    setAttemptEnded(true)
    stopCamera()
    if (!online || !navigator.onLine) { setError('The attempt has ended. Reconnect to submit it and view your score.'); return }
    const completeAnswers = collectAnswers(attempt, answersRef.current)
    persistDraft(answersRef.current, true)
    submissionInFlight.current = true
    setWorking(true); setError('')
    try {
      const submitted = finalExamActive ? await submitFinalExamAttempt(attempt.id, completeAnswers) : await submitPracticeAttempt(attempt.id, completeAnswers)
      setResult(submitted)
      try { localStorage.removeItem(attemptDraftKey) } catch { /* Submission is already recorded. */ }
      setConfirmSubmit(false)
      setFullscreenLost(false)
      if (document.fullscreenElement) void document.exitFullscreen()
      if (finalExamActive && submitted.passed === true && submitted.certificate) {
        const certificate = certificateFromFinalExam(submitted.certificate, learnerId)
        setIssuedCertificate(certificate)
        await onCertificateIssued(certificate)
      }
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not submit this practice test.') }
    finally { submissionInFlight.current = false; setWorking(false) }
  }

  interruptExam.current = () => {
    if (!activeExam || attemptEnded || submissionInFlight.current) return
    persistDraft(answersRef.current, true)
    setFullscreenLost(true)
    setAttemptEnded(true)
    setConfirmSubmit(false)
    void submit(true)
  }
  retrySubmission.current = () => { void submit(true) }

  useEffect(() => {
    if (!attempt || result || attemptEnded || remainingSeconds <= 0) return
    const timer = window.setTimeout(() => setRemainingSeconds(value => Math.max(0, value - 1)), 1000)
    return () => window.clearTimeout(timer)
  }, [attempt?.id, result, remainingSeconds, attemptEnded])
  useEffect(() => {
    if (attempt && !result && remainingSeconds === 0) void submit(true)
  }, [attempt?.id, result, remainingSeconds])

  const showScore = result?.summary_available !== false && result?.score != null
  const showReview = premiumActive && result?.review_available === true
  const assessmentKind = finalExamActive ? 'final' : 'practice'
  const questionStatuses = attempt?.questions.map(question => questionHasCompleteAnswer(question, answers[question.id])
    ? 'answered' : hasResponse(answers[question.id]) ? 'partial' : 'unanswered') ?? []
  const answeredCount = questionStatuses.filter(status => status === 'answered').length

  return <>{!online && !examFocused && <p className="feature-note network-required-note" role="status">Starting or submitting a practice exam requires an internet connection. Saved lesson text remains available offline.</p>}{!attempt && !result && !setupSelection && <PageIntro compact eyebrow={finalExamPath ? 'READY FOR YOUR NEXT MILESTONE' : 'PRACTICE AND PREPARE'} title={finalExamPath ? `Final exam · ${finalExamPath.name}` : 'Practice Tests'} description={finalExamPath ? 'Pass the course exam to earn a certificate for your profile.' : 'Build exam-day confidence with focused practice, one question at a time.'} icon={GraduationCap}>
      {premiumActive && !setupSelection && <a className="button subtle-button" href={assessmentHistoryLink(finalExamPath ? 'final' : 'practice')}><History size={17}/>Test history</a>}
    </PageIntro>}
    {error && !confirmSubmit && (!attempt || result) && <div className="mock-error" role="alert"><b>Practice test</b><span>{error}</span></div>}
    {finalExamPath && !attempt && !result && !setupSelection && <section className="mock-final-exam-card"><span className="mock-icon"><GraduationCap size={20}/></span><div className="mock-final-exam-copy"><div className="eyebrow spaced">FINAL EXAM</div><h2>{finalExamPath.name}</h2><p>Complete each required section to unlock your final exam. Your saved progress is checked before the exam starts.</p>{sectionProgress.length > 0 && <div className="final-exam-sections" aria-label="Required section progress">{sectionProgress.map(section => <div className="final-exam-section" key={section.id}><span className={section.status === 'mastered' ? 'section-complete' : 'section-incomplete'}>{section.status === 'mastered' ? <CheckCircle2 size={14}/> : <span aria-hidden="true"/>}</span><span>{section.title}</span><small>{sectionStatusLabel(section.status)}</small></div>)}</div>}</div><div className="mock-final-exam-actions"><button className="button subtle-button" onClick={() => onBackToCourse()}><ArrowLeft size={15}/>Back to course</button><button className="button primary" disabled={working} onClick={() => requestBegin('learning', { path: finalExamPath })}>{working ? 'Preparing exam…' : 'Start final exam'} <ArrowRight size={15}/></button></div></section>}
    {result ? <section className="mock-question-card mock-result-summary">
      <button className="back-link" onClick={backToTests}><ArrowLeft size={15}/>Back to tests</button>
      <div className="eyebrow spaced">{testTitle}</div>
      <h2>{showScore ? `You scored ${result.score} out of ${result.total_questions}` : 'Test submitted'}</h2>
      {showScore && <>
        <div className="mock-result-score"><b>{Math.round((result.score ?? 0) / Math.max(1, result.total_questions) * 100)}%</b><span>Score percentage</span></div>
        <p className={`mock-test-status ${result.passed ? 'completed' : 'review'}`}>{result.passed ? 'Passed' : 'Needs review'} · Pass mark {result.pass_threshold ?? 70}%</p>
      </>}
      <p>Completed {dateLabel(result.completed_at)}</p>
      {finalExamActive && finalExamPassed && issuedCertificate && <>
        <div className="mock-certificate-success"><span><CheckCircle2 size={19}/></span><div><b>Course complete</b><small>Certificate {issuedCertificate.certificateNumber} is in your profile.</small></div><button className="button subtle-button" onClick={onViewCertificates}><Award size={15}/>View certificate</button></div>
        {finalExamPath && <CourseCompletionActions learnerId={authenticatedLearnerId} path={finalExamPath} certificate={issuedCertificate}/>}
      </>}
      <div className="mock-result-actions">
        {lastSelection && <button className="button primary" disabled={working} onClick={() => requestBegin(lastSelection.mode, lastSelection.mode === 'learning' ? { path: lastSelection.path } : { exam: lastSelection.exam, subtest: lastSelection.subtest })}><RotateCcw size={15}/>Retake exam</button>}
        {preparePath && <button className="button subtle-button" onClick={() => onBackToCourse(preparePath.id)}><BookOpen size={15}/>Prepare topics</button>}
        {premiumActive && <a className="button subtle-button" href={assessmentHistoryLink(assessmentKind, result.attempt_id)}>View and compare attempts</a>}
      </div>
      {showReview ? <section className="mock-answer-review">
        <h3>Review your answers</h3>
        {attempt?.questions.map((question, index) => {
          const answer = result.answers.find(item => item.question_id === question.id)
          if (!answer) return null
          const selected = answer.response ?? answer.selected_option_ids ?? answer.selected_option_id
          const correct = answer.correct_response ?? answer.correct_option_ids ?? answer.correct_option_id
          return <AssessmentAnswerCard key={question.id} question={question} index={index}
            selected={selected} correct={correct} isCorrect={answer.is_correct} explanation={answer.explanation}>
            <AssessmentExplanation load={(onEvent, signal) => explainAssessmentQuestion(assessmentKind, result.attempt_id, question.id, onEvent, signal)} onUsageChanged={onAiUsageChanged}/>
          </AssessmentAnswerCard>
        })}
      </section> : premiumActive === false && <div className="mock-answer-review">
        <h3>Question review is included with Premium</h3>
        <p>See the official answers, ask AI for an explanation, and compare your attempts.</p>
        <a className="button primary" href={assessmentUpgradeLink(assessmentKind, result.attempt_id)}>Unlock this review</a>
      </div>}
    </section>
      : attempt ? <section className="practice-exam-shell" data-exam-workspace>
        {confirmSubmit && <ExamSubmitConfirmation total={attempt.questions.length} answered={answeredCount} submitting={working} allRequired={false} error={error} onCancel={() => { setConfirmSubmit(false); setError('') }} onConfirm={() => void submit(false, true)}/>}
        {fullscreenLost && !result && <div className="practice-fullscreen-lock" role="alertdialog" aria-modal="true" aria-labelledby="fullscreen-lock-title"><section><h2 id="fullscreen-lock-title">Submitting your exam</h2><p>The exam ended after an interruption. Your saved answers are being submitted.</p>{!online && <p role="status">Connection lost. The server will submit its last saved answers. This page will check for the result when you reconnect.</p>}{error && <p className="mock-api-state error" role="alert">{error}</p>}</section></div>}
        <div className="practice-exam-layout" ref={controlsRef}>
          <div className="practice-exam-statusbar">
            <div className="practice-exam-status-left">
              <span className="practice-exam-clock" aria-label={`Time remaining ${remainingTimeLabel(remainingSeconds)}`}><Clock3 size={17}/><b>{remainingTimeLabel(remainingSeconds)}</b></span>
              <span className="practice-exam-mode">{attempt.mode === 'exam' ? 'EXAM MODE (STANDARD)' : 'PRACTICE MODE'}</span>
              <span className="practice-exam-title">{testTitle}</span>
            </div>
            <div className="practice-exam-status-actions">
              {current && <button type="button" className={`practice-exam-review-button ${reviewQuestions.includes(current.id) ? 'marked' : ''}`} aria-pressed={reviewQuestions.includes(current.id)} onClick={() => setReviewQuestions(items => items.includes(current.id) ? items.filter(id => id !== current.id) : [...items, current.id])}><Flag size={15}/>{reviewQuestions.includes(current.id) ? 'Marked for Review' : 'Mark for Review'}</button>}
              <button type="button" className="practice-exam-questions-button" aria-controls="practice-exam-questions" aria-expanded={showQuestionReview} onClick={() => setShowQuestionReview(value => !value)}><ListChecks size={16}/>Questions ({answeredCount}/{attempt.questions.length})</button>
              <button type="button" className="practice-exam-submit" disabled={working || bankReviewOnly} onClick={() => void submit()}>{working ? 'Submitting…' : bankReviewOnly ? 'Submission unavailable' : 'Submit exam'} <ArrowRight size={17}/></button>
            </div>
          </div>

          <div className="practice-exam-workspace">
            <div className="practice-exam-card">
              <header className="practice-exam-question-header"><b>QUESTION {index + 1} OF {attempt.questions.length}</b><span>Domain: {current?.concept || 'General'}</span></header>
              <div className="practice-exam-question-content" ref={questionContentRef} tabIndex={0} role="region" aria-label="Question content">
                {error && !confirmSubmit && !fullscreenLost && <p className="mock-api-state error" role="alert">{error}</p>}
                {bankReviewOnly && <p className="mock-api-state" role="status">{bankReviewMessage} <button className="button subtle-button" onClick={backToTests}>Back to tests</button></p>}
                {current && <>
                  {!current.question_html && <><CaseStudyPanel question={current}/>{current.image_url && questionType(current) !== 'hotspot' && <img className="exam-question-image" src={current.image_url} alt={current.content?.image && typeof current.content.image === 'object' ? current.content.image.alt ?? 'Visual used in this question' : 'Visual used in this question'}/>}{!isInlineDropdown(current) && <ExamPrompt prompt={current.prompt}/>}{current.prompt_bullets?.length ? <ul className="exam-prompt-bullets">{current.prompt_bullets.map((point, pointIndex) => <li key={`${current.id}-point-${pointIndex}`}>{point}</li>)}</ul> : null}{current.exam_instruction && <p className="exam-pdf-instruction">{current.exam_instruction}</p>}{current.exam_note && <p className="exam-pdf-note"><b>NOTE:</b> {current.exam_note}</p>}</>}
                  {!isQuestionRenderable(current) ? <div className="mock-api-state error" role="status">{current.unavailable_reason ?? unavailableQuestionReason(current)}</div> : <PracticeQuestionRenderer question={current} response={answers[current.id]} onChange={setCurrentResponse}/>}
                </>}
              </div>
              <footer className="practice-exam-footer">
                <button type="button" className="practice-exam-previous" disabled={index === 0 || working} onClick={() => goToQuestion(index - 1)}><ArrowLeft size={17}/>Previous</button>
                {index < attempt.questions.length - 1 && <button type="button" className="practice-exam-next" disabled={working} onClick={() => goToQuestion(index + 1)}>Next <ArrowRight size={17}/></button>}
              </footer>
            </div>

            <aside className={`practice-exam-sidebar${showQuestionReview ? ' questions-open' : ''}`}>
              {showCamera && <ExamCameraPreview stream={cameraStream} error={cameraError}/>}
              <nav className="practice-exam-review-list" id="practice-exam-questions" aria-label="Question navigator">
                <div className="practice-exam-review-summary">
                  <h2>Questions</h2>
                  <p>{answeredCount} of {attempt.questions.length} answered</p>
                  <progress value={answeredCount} max={attempt.questions.length} aria-label="Questions answered"/>
                </div>
                <div className="practice-exam-review-grid">
                  {attempt.questions.map((question, questionIndex) => {
                    const status = questionStatuses[questionIndex]
                    const marked = reviewQuestions.includes(question.id)
                    const statusLabel = status === 'partial' ? 'partly answered' : status
                    return <button type="button" key={question.id} className={status} aria-current={questionIndex === index ? 'step' : undefined}
                      aria-label={`Question ${questionIndex + 1}, ${statusLabel}${marked ? ', marked for review' : ''}`}
                      onClick={() => { goToQuestion(questionIndex); questionContentRef.current?.focus({ preventScroll: true }) }}>
                      {questionIndex + 1}{marked && <Flag className="practice-exam-review-flag" size={10} aria-hidden="true"/>}
                    </button>
                  })}
                </div>
                <ul className="practice-exam-review-key">
                  <li><span className="answered"/>Answered</li>
                  <li><span className="partial"/>Partial</li>
                  <li><Flag size={12} aria-hidden="true"/>Marked</li>
                </ul>
              </nav>
            </aside>
          </div>
        </div>
      </section>
      : setupSelection ? <section className="mock-mode-card mock-setup-card" data-exam-workspace>
        <div className="mock-mode-heading">
          <span className="mock-icon"><GraduationCap size={19}/></span>
          <div><h2>Exam setup</h2><p>Enable your camera, verify your display, and enter fullscreen to start.</p></div>
        </div>
        <p className="exam-setup-privacy-note">Your camera preview stays on this device until the exam ends. Leaving fullscreen or switching away submits the attempt. After 45 seconds without a connection, the server submits the last answers it received.</p>
        <div className="mock-setup-checks">
          <article className={`mock-setup-check${cameraChecked ? ' complete' : ''}`}>
            <span className="mock-setup-icon"><Video size={19}/></span>
            <div><h3>Enable your camera</h3>
              <p>{cameraChecked ? 'Your camera is ready.' : 'Allow camera access to see your live preview.'}</p>
              {cameraError && <p role="alert">{cameraError}</p>}
            </div>
            <button className="button subtle-button" disabled={working || cameraRequesting} onClick={() => void enableCamera()}>
              {cameraRequesting ? 'Opening camera…' : cameraChecked ? 'Reconnect camera' : 'Enable camera'}
            </button>
            {cameraStream && <ExamCameraPreview stream={cameraStream}/>}
          </article>
          <article className={`mock-setup-check${monitorChecked ? ' complete' : ''}`}>
            <span className="mock-setup-icon"><Monitor size={19}/></span>
            <div><h3>Check connected displays</h3><p>{monitorCheckMessage || 'Your browser will check whether more than one display is active.'}</p></div>
            <button className="button subtle-button" disabled={working} onClick={() => void checkMonitors()}>{monitorChecked ? 'Check again' : 'Check displays'}</button>
          </article>
          <article className={`mock-setup-check${fullscreenChecked ? ' complete' : ''}`}>
            <span className="mock-setup-icon"><Maximize2 size={19}/></span>
            <div><h3>Enter fullscreen mode</h3><p>{fullscreenChecked ? 'Fullscreen is active. Leaving fullscreen after starting submits the exam.' : 'Enter fullscreen before starting the exam.'}</p></div>
            <button className="button subtle-button" disabled={working} onClick={() => void enterFullscreen()}>{fullscreenChecked ? 'Re-enter fullscreen' : 'Enter fullscreen'}</button>
          </article>
        </div>
        {setupError && <p className="mock-api-state error" role="alert">{setupError}</p>}
        <div className="mock-final-exam-actions">
          <button className="button subtle-button" disabled={working} onClick={cancelSetup}>Cancel setup</button>
          <button className="button primary" disabled={!setupChecksPassed || cameraRequesting || !online || working} onClick={() => void startAfterSetup()}>
            {working ? 'Starting exam…' : 'Start exam'} <ArrowRight size={15}/>
          </button>
        </div>
      </section>
      : subtestExam ? <section className="mock-mode-card mock-subtest-picker">
        <button className="back-link" onClick={() => { setSubtestExam(null); setError('') }}><ArrowLeft size={15}/>Choose another exam</button>
        <div className="mock-mode-heading"><span className="mock-icon"><GraduationCap size={19}/></span><div><div className="eyebrow spaced">PRACTICE BY EXAM</div><h2>{subtestExam.name}</h2><p>{premiumActive ? 'Review your saved results or start another attempt.' : 'Choose a test to practice. Premium includes saved results and attempt comparisons.'}</p></div></div>
        {historyLoading && <p className="mock-api-state" role="status">Loading your test results…</p>}
        {historyError && <div className="mock-api-state error" role="alert"><p>{historyError}</p><button className="button subtle-button" onClick={() => setHistoryRefresh(value => value + 1)}>Reload results</button></div>}
        {(!premiumActive || !historyLoading && !historyError) && <div className="mock-choice-list">{makeExamSubtests(subtestExam.question_count ?? 0).map(subtest => {
          const saved = summarizeSubtest(examHistory, subtest.offset, subtest.questionCount)
          return <article className="mock-saved-test" key={subtest.testNumber}>
            <div className="mock-choice-row">
              <span className="mock-icon">{saved.completed ? <CheckCircle2 size={18}/> : <BookOpen size={18}/>}</span>
              <div className="mock-choice-copy"><b>Test {subtest.testNumber}</b>
                {saved.latest ? <><span className={`mock-test-status ${saved.completed ? 'completed' : 'review'}`}>{saved.completed ? 'Completed' : 'Needs review'}</span><small>Latest score {saved.latest.score_percentage}% · {dateLabel(saved.latest.completed_at)}</small></> : <small>Not started</small>}
              </div>
              <div className="mock-saved-test-actions">
                {saved.latest && <button className="button subtle-button" disabled={working || !online} onClick={() => void openSavedAttempt(saved.latest, subtest)}>View results</button>}
                <button className="button primary" disabled={working || !online} onClick={() => requestBegin('exam', { exam: subtestExam, subtest })}>{saved.latest ? 'Retake exam' : 'Start test'} <ChevronRight size={15}/></button>
              </div>
            </div>
            {saved.attempts.length > 1 && <details className="mock-attempt-history"><summary>Attempt history ({saved.attempts.length})</summary>{saved.attempts.map((savedAttempt, attemptIndex) => <button key={savedAttempt.id} disabled={working || !online} onClick={() => void openSavedAttempt(savedAttempt, subtest)}><span>{dateLabel(savedAttempt.completed_at)}{attemptIndex === 0 ? ' · Latest' : ''}</span><b>{savedAttempt.score_percentage}% · {savedAttempt.passed ? 'Passed' : 'Needs review'}</b><ChevronRight size={14}/></button>)}</details>}
          </article>
        })}</div>}
        {!historyLoading && !historyError && olderTestVersions.length > 0 && <details className="mock-attempt-history"><summary>Other saved attempts ({olderTestVersions.length})</summary>{olderTestVersions.map(saved => <button key={saved.id} disabled={working || !online} onClick={() => void openSavedAttempt(saved, { testNumber: Math.floor(saved.question_offset / 50) + 1, offset: saved.question_offset, questionCount: saved.total_questions })}><span>{dateLabel(saved.completed_at)} · {saved.total_questions} questions</span><b>{saved.score_percentage}% · {saved.passed ? 'Passed' : 'Needs review'}</b><ChevronRight size={14}/></button>)}</details>}
      </section>
      : <section className="mock-exam-picker" aria-label="Practice exams">
        <div className="exam-picker-toolbar">
        {examProviders.length > 0 && <div className="exam-provider-tabs" role="tablist" aria-label="Choose cloud platform">
          {examProviders.map(provider => <button type="button" key={provider} role="tab" aria-selected={examProvider === provider} className={examProvider === provider ? 'active' : ''} onClick={() => { setExamProvider(provider); setExamSearch('') }}>
            <span className="provider-mark"><b>{providerBadge(provider)}</b></span><span>{provider === 'Microsoft Azure' ? 'Azure' : provider === 'Google Cloud' ? 'GCP' : provider}</span>
          </button>)}
        </div>}
        {examProviders.length > 0 && <label className="search-field mock-exam-search"><Search size={16}/><input aria-label={`Search ${examProvider} exams`} placeholder={`Search ${examProvider === 'Microsoft Azure' ? 'Azure' : examProvider} certifications…`} value={examSearch} onChange={event => setExamSearch(event.target.value)}/></label>}
        </div>
        {loadingExams ? <p className="mock-api-state">Loading available exams…</p> : examError ? <div className="mock-api-state error"><p>{examError}</p><button className="button subtle-button" onClick={() => void loadExams()}>Try again</button></div> : examProviders.length === 0 ? <p className="empty-copy">No practice exams are available yet.</p> : visibleExams.length === 0 ? <p className="empty-copy">{examSearch ? 'No certifications match your search.' : `No ${examProvider} certifications are available yet.`}</p> : <div className="exam-cert-grid">
          {visibleExams.map(exam => {
            const provider = providerName(exam.provider_id, exam.provider_name)
            const bankAvailable = exam.question_bank_available !== false || isAi900Exam(exam)
            return <button type="button" className="exam-cert-card" key={exam.id} aria-label={`Open ${exam.name}`} disabled={working || !bankAvailable} onClick={() => setSubtestExam(exam)}>
              <span className="exam-cert-card-top"><span className="provider-mark"><b>{providerBadge(provider)}</b></span><ChevronRight size={18}/></span>
              <span className="exam-cert-card-copy"><b>{exam.name}</b><small>{exam.exam_code} · {exam.level}</small>
                {isRetiredExam(exam) && <em className="exam-bank-unavailable">Retired exam · published practice questions remain available</em>}
                {!bankAvailable && <em className="exam-bank-unavailable">A practice question bank is not available yet.</em>}
              </span>
              <span className="exam-cert-card-action">{working ? 'Loading exam…' : bankAvailable ? 'Start practice exam' : 'Unavailable'} <ArrowRight size={15}/></span>
            </button>
          })}
        </div>}
      </section>
    }
  </>
}


function questionType(question: PracticeQuestion) {
  const raw = rendererKind(question)
  if (raw === 'yes_no_statements') return raw
  if (raw === 'dropdown') return raw
  if (raw === 'drag_drop' || raw === 'drag_drop_match' || raw === 'drag_drop_workflow') return 'drag_drop'
  if (raw === 'image_choice') return 'single_choice'
  if (raw === 'hotspot' || question.hotspots?.length || question.statements?.length) return 'hotspot'
  if (raw === 'multiple_select' || (question.content?.required_selections ?? question.select_count ?? 1) > 1) return 'multiple_select'
  return 'single_choice'
}
function CaseStudyPanel({ question }: { question: PracticeQuestion }) {
  if (!question.case_study) return null
  const title = typeof question.case_study === 'string' ? 'Case study' : question.case_study.title ?? 'Case study'
  const content = typeof question.case_study === 'string' ? question.case_study : question.case_study.content ?? question.case_study.body ?? ''
  return <aside className="exam-case-study"><b>{title}</b><p>{content}</p></aside>
}
export function ExamPrompt({ prompt }: { prompt: string }) {
  return <div className="exam-pdf-prompt">{formatExamPrompt(prompt).map((block, index) => block.kind === 'bullets'
    ? <ul key={`prompt-${index}`}>{block.items.map((item, itemIndex) => <li key={`bullet-${itemIndex}`}>{item}</li>)}</ul>
    : block.kind === 'note'
      ? <p className="exam-pdf-prompt-note" key={`prompt-${index}`}><b>NOTE:</b> {block.text}</p>
      : <p key={`prompt-${index}`}>{block.text}</p>)}</div>
}
type ReviewAnswerLine = { label: string; answer: string }
function reviewAnswerLines(question: PracticeQuestion, raw: unknown): ReviewAnswerLine[] {
  if (raw == null || raw === '') return [{ label: 'Answer', answer: 'No answer submitted' }]
  const content = question.content ?? {}
  const statements = content.statements ?? question.statements ?? []
  const dropdowns = content.dropdown_responses ?? []
  const targets = content.answer_areas ?? question.match_targets ?? []
  const items = content.items ?? content.modules ?? question.matching_items ?? []
  const options = [
    ...question.options,
    ...statements.flatMap(statement => statement.options ?? []),
    ...dropdowns.flatMap(dropdown => dropdown.options),
    ...items,
    ...targets,
  ]
  const textFor = (value: unknown) => {
    if (typeof value !== 'string') return String(value ?? 'No answer submitted')
    return options.find(option => option.id === value)?.text ?? options.find(option => option.id === value)?.label ?? question.hotspots?.find(hotspot => hotspot.id === value)?.label ?? value
  }
  if (questionType(question) === 'yes_no_statements' && statements.length) {
    const values = typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {}
    return statements.map((statement, index) => ({
      label: statement.text || `Statement ${index + 1}`,
      answer: textFor(values[statement.id]),
    }))
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    const values = raw as Record<string, unknown>
    return Object.entries(values).map(([key, value], index) => {
      const statement = statements.find(item => item.id === key)
      const dropdown = dropdowns.find(item => item.id === key)
      const target = targets.find(item => item.id === key)
      const workflowTarget = content.workflow_nodes?.find(item => item.id === key)
      const label = statement?.text ?? target?.text ?? dropdown?.text_before ?? workflowTarget?.label ?? workflowTarget?.text ?? `Answer ${index + 1}`
      const answer = textFor(value)
      const suffix = dropdown?.text_after?.trim()
      return { label, answer: suffix ? `${answer}${/^[.,!?;:]/.test(suffix) ? '' : ' '}${suffix}` : answer }
    })
  }
  if (Array.isArray(raw)) return raw.map((value, index) => ({ label: `Answer ${index + 1}`, answer: textFor(value) }))
  return [{ label: 'Answer', answer: textFor(raw) }]
}
export function ReviewAnswerDisplay({ question, value, heading }: { question: PracticeQuestion; value: unknown; heading: string }) {
  const lines = reviewAnswerLines(question, value)
  return <div className="mock-answer-review-structured"><b>{heading}</b>{lines.map((line, index) => <div className="mock-answer-review-readable-line" key={`${line.label}-${index}`}><span>{line.label}</span><strong>{line.answer}</strong></div>)}</div>
}

export function AssessmentAnswerCard({ question, index, selected, correct, isCorrect, explanation, children, legacy }: {
  question: PracticeQuestion; index: number; selected: unknown; correct: unknown;
  isCorrect: boolean; explanation?: string | null; children?: ReactNode; legacy?: boolean;
}) {
  return <article className={`mock-answer-review-item ${isCorrect ? 'correct' : 'incorrect'}`}>
    <div className="mock-answer-review-heading"><b>Question {index + 1}</b><span>{isCorrect ? 'Correct' : 'Incorrect'}</span></div>
    <div className="mock-answer-review-prompt">
      <CaseStudyPanel question={question}/><ExamPrompt prompt={question.prompt}/>
      {!!question.prompt_bullets?.length && <ul>{question.prompt_bullets.map((bullet, i) => <li key={i}>{bullet}</li>)}</ul>}
      {question.exam_instruction && <p>{question.exam_instruction}</p>}
      {question.exam_note && <p>{question.exam_note}</p>}
      {question.image_url && <img src={question.image_url} alt="Question reference"/>}
      {question.diagram_url && <img src={question.diagram_url} alt="Question diagram"/>}
    </div>
    {legacy && <p>This older attempt shows the current question wording.</p>}
    <ReviewAnswerDisplay question={question} value={selected} heading="Your answer"/>
    {correct == null ? <p>The original correct answer is unavailable.</p>
      : <ReviewAnswerDisplay question={question} value={correct} heading="Official correct answer"/>}
    {explanation && <div className="mock-answer-explanation"><b>Published explanation</b><p>{explanation}</p></div>}
    {correct != null && children}
  </article>
}

export function examExplanationPrompt(question: PracticeQuestion, answer: PracticeAnswerResult) {
  const selected = answer.selected_option_ids ?? (answer.selected_option_id ? [answer.selected_option_id] : [])
  const correct = answer.correct_option_ids ?? (answer.correct_option_id ? [answer.correct_option_id] : [])
  return 'Explain this entire exam question in simple English. Explain every statement and answer area in order, why each correct answer is right, and why my answer is wrong when it differs. Use short headings, paragraphs, and lists.\nQuestion data:\n' + JSON.stringify({
    question: question.prompt, case_study: question.case_study,
    instructions: question.exam_instruction, note: question.exam_note, bullets: question.prompt_bullets,
    choices: question.options.map(option => option.text),
    answer_areas: question.content?.dropdown_responses?.map(row => ({ before: row.text_before, choices: row.options.map(option => option.text), after: row.text_after })),
    matching_items: (question.content?.items ?? question.content?.modules)?.map(item => item.text),
    your_answer: reviewAnswerLines(question, answer.response ?? selected),
    correct_answer: reviewAnswerLines(question, answer.correct_response ?? correct),
    published_explanation: answer.explanation,
  })
}

export function PracticeQuestionRenderer({ question, response, onChange }: { question: PracticeQuestion; response: QuestionResponse | undefined; onChange: (response: QuestionResponse) => void }) {
  if (question.question_html) return <HtmlQuestionContent html={question.question_html} response={response} onChange={onChange}/>
  const type = questionType(question)
  if (type === 'dropdown') {
    const values = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
    const dropdowns = question.content?.dropdown_responses ?? []
    const renderSelect = (dropdown: typeof dropdowns[number], label: string) =>
      <select aria-label={label} value={String(values[dropdown.id] ?? '')}
        onChange={event => onChange({ ...values, [dropdown.id]: event.target.value })}>
        <option value="">Select an option</option>
        {dropdown.options.map(option => <option key={option.id} value={option.id}>{option.text}</option>)}
      </select>

    const promptIsSentence = isInlineDropdown(question)
    const tokens = promptIsSentence && question.content?.inline_prompt ? question.prompt.split(/(\{blank\d+\})/i) : []
    if (tokens.length > 1) {
      let blankIndex = 0
      return <section className="exam-answer-area"><p className="exam-sentence-completion">{tokens.map((token, index) => {
        const blankMatch = token.match(/^\{(blank\d+)\}$/i)
        if (!blankMatch) return token
        const position = blankIndex++
        const dropdown = dropdowns.find(item => item.id.toLowerCase() === blankMatch[1].toLowerCase()) ?? dropdowns[position]
        return <span className="exam-sentence-answer" key={index}>
          {dropdown ? renderSelect(dropdown, `Answer area ${position + 1}`) : '[answer area unavailable]'}
        </span>
      })}</p></section>
    }

    const [dropdown] = dropdowns
    const stem = dropdown?.text_before?.trim()
    const suffix = dropdown?.text_after?.trim() ?? ''
    if (dropdowns.length === 1 && stem && (promptIsSentence || suffix)) {
      const punctuation = suffix.match(/^[.,!?;:]+/)?.[0] ?? ''
      const trailingText = suffix.slice(punctuation.length).trim()
      return <section className="exam-answer-area">
        {!promptIsSentence && question.content?.text_before && <p>{question.content.text_before}</p>}
        <p className="exam-sentence-completion">
          {stem}{' '}
          <span className="exam-sentence-answer">{renderSelect(dropdown, 'Complete the sentence')}{punctuation}</span>
          {trailingText && ` ${trailingText}`}
        </p>
      </section>
    }

    return <section className="exam-answer-area">
      <h3>Answer Area</h3>
      {question.content?.text_before && <p>{question.content.text_before}</p>}
      <div className="exam-dropdown-rows">{dropdowns.map((dropdown, index) => {
        const label = dropdown.text_before || `Answer area ${index + 1}`
        return <label className="exam-dropdown-row" key={dropdown.id}>
          <span>{label}</span>
          <span className="exam-dropdown-answer">
            {renderSelect(dropdown, label)}
            {dropdown.text_after && <span>{dropdown.text_after}</span>}
          </span>
        </label>
      })}</div>
    </section>
  }
  if (type === 'multiple_select') {
    const selected = Array.isArray(response) ? response : []
    const limit = question.content?.required_selections ?? question.select_count ?? Infinity
    return <div className="exam-pdf-choice-list exam-pdf-multi-select" aria-label={`Select ${Number.isFinite(limit) ? limit : 'all'} answers`}><p className="multi-select-instruction">{Number.isFinite(limit) ? `Select ${limit} answers.` : 'Select all that apply.'}</p>{question.options.map((option, optionIndex) => <label className="exam-pdf-choice" key={option.id}><input type="checkbox" checked={selected.includes(option.id)} disabled={!selected.includes(option.id) && selected.length >= limit} onChange={event => onChange(event.target.checked ? [...selected, option.id] : selected.filter(id => id !== option.id))}/><span className="exam-pdf-choice-label">{option.choice_label ?? String.fromCharCode(65 + optionIndex)}.</span><span>{option.text}</span></label>)}</div>
  }
  if (type === 'yes_no_statements') {
    const values = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
    const statements = question.content?.statements ?? []
    const yesNo = question.options.length ? question.options : [{ id: 'yes', text: 'Yes' }, { id: 'no', text: 'No' }]
    return <section className="exam-answer-area"><h3>Answer Area</h3><div className="exam-statement-table-wrap"><table className="exam-statement-table"><thead><tr><th scope="col">Statements</th>{yesNo.map(choice => <th scope="col" key={choice.id}>{choice.text}</th>)}</tr></thead><tbody>{statements.map((statement, index) => <tr key={statement.id}><th scope="row">{statement.text}</th>{yesNo.map(choice => <td key={choice.id}><label><input type="radio" name={`${question.id}-${statement.id}`} aria-label={`${choice.text} for statement ${index + 1}`} checked={values[statement.id] === choice.id} onChange={() => onChange({ ...values, [statement.id]: choice.id })}/></label></td>)}</tr>)}</tbody></table></div></section>
  }
  if (type === 'hotspot') {
    const values = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
    const statements = question.statements ?? []
    const options = question.options
    const sentenceOptions = statements[0]?.options ?? options
    const completionParts = question.sentence_completion?.split(/_{3,}/) ?? []
    return <div className="hotspot-answer-list">{question.image_url && <div className="exam-hotspot-figure"><img className="exam-hotspot-image" src={question.image_url} alt="Question image with selectable hotspot regions"/>{question.hotspots?.length ? <div className="exam-hotspot-regions">{question.hotspots.map(hotspot => <button key={hotspot.id} type="button" style={{ left: `${hotspot.x}%`, top: `${hotspot.y}%`, width: `${hotspot.width ?? 8}%`, height: `${hotspot.height ?? 8}%` }} className={values.hotspot === hotspot.id ? 'selected' : ''} aria-label={hotspot.label} onClick={() => onChange({ ...values, hotspot: hotspot.id })}>{hotspot.label}</button>)}</div> : null}</div>}{question.sentence_completion && <p className="exam-sentence-completion">{completionParts[0]}<select aria-label="Select the missing word or phrase" value={values['blank-1'] ?? ''} onChange={event => onChange({ ...values, 'blank-1': event.target.value })}><option value="">Select an option</option>{sentenceOptions.map(option => <option key={option.id} value={option.id}>{option.text}</option>)}</select>{completionParts[1]}</p>}{!question.sentence_completion && !question.image_url && statements.map((statement, index) => { const statementOptions = statement.options?.length ? statement.options : options.length ? options : [{ id: 'yes', text: 'Yes' }, { id: 'no', text: 'No' }]; return <label className="hotspot-statement" key={statement.id}><span><b>{index + 1}.</b> {statement.text}</span><select aria-label={`Answer for statement ${index + 1}`} value={values[statement.id] ?? ''} onChange={event => onChange({ ...values, [statement.id]: event.target.value })}><option value="">Select an answer</option>{statementOptions.map(option => <option key={option.id} value={option.id}>{option.text}</option>)}</select></label>})}</div>
  }
  if (type === 'drag_drop') {
    const values = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
    const workflow = rendererKind(question) === 'drag_drop_workflow'
    const items = workflow ? question.content?.modules ?? [] : question.content?.items?.length ? question.content.items : question.matching_items?.length ? question.matching_items : question.options
    const targets: { id: string; text: string; x?: number; y?: number; width?: number; height?: number }[] = workflow ? question.content?.workflow_nodes?.filter(node => node.kind === 'answer_slot').map((node, index) => ({ id: node.id, text: node.label ?? node.text ?? `Module position ${index + 1}` })) ?? [] : question.content?.answer_areas ?? question.match_targets ?? []
    if (!workflow && question.content?.answer_mode === 'dropdown') {
      return <section className="exam-answer-area matching-dropdown-area"><h3>{question.content?.answer_area_label ?? 'Answer Area'}</h3><div className="matching-dropdown-rows">{targets.map(target => <label className="matching-dropdown-row" key={target.id}><span>{target.text}</span><select aria-label={`Answer for ${target.text}`} value={String(values[target.id] ?? '')} onChange={event => onChange({ ...values, [target.id]: event.target.value })}><option value="">Select an option</option>{items.map(item => <option key={item.id} value={item.id}>{item.label ?? item.text}</option>)}</select></label>)}</div></section>
    }
    const dropOnTarget = (targetId: string, itemId: string) => { if (items.some(item => item.id === itemId)) onChange({ ...values, [targetId]: itemId }) }
    if (!workflow && !question.diagram_url) {
      return <section className="exam-answer-area"><div className="exam-dragdrop-grid"><h3>Answer Options</h3><h3 className="exam-dragdrop-area-heading">Answer Area</h3><div className="exam-dragdrop-items">{items.map(item => <button type="button" draggable key={item.id} onDragStart={event => event.dataTransfer.setData('text/plain', item.id)} onClick={() => { const openTarget = targets.find(target => !values[target.id]); if (openTarget) onChange({ ...values, [openTarget.id]: item.id }) }}>{item.label ?? item.text}</button>)}</div><div className="exam-dragdrop-rows">{targets.map((target, index) => { const assigned = items.find(item => item.id === values[target.id]); return <div className="exam-dragdrop-row" key={target.id}><div><b>{index + 1}.</b> {target.text}</div><div className={`exam-dragdrop-target ${assigned ? 'filled' : ''}`} role="status" aria-label={`Answer area ${index + 1}: ${assigned?.label ?? assigned?.text ?? 'empty'}`} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); dropOnTarget(target.id, event.dataTransfer.getData('text/plain')) }}>{assigned?.label ?? assigned?.text ?? ''}</div></div>})}</div></div></section>
    }
    const itemBank = <div className="matching-item-bank" aria-label="Modules or items to drag">{items.map(item => <button type="button" draggable key={item.id} onDragStart={event => event.dataTransfer.setData('text/plain', item.id)} onClick={() => { const openTarget = targets.find(target => !values[target.id]); if (openTarget) onChange({ ...values, [openTarget.id]: item.id }) }}>{item.label ?? item.text}</button>)}</div>
    const acceptDrop = (event: React.DragEvent, targetId: string) => { event.preventDefault(); dropOnTarget(targetId, event.dataTransfer.getData('text/plain')) }
    const textTargets = <div className="matching-drop-targets">{targets.map((target, index) => { const assigned = items.find(item => item.id === values[target.id]); return <div className="matching-target" key={target.id} onDragOver={event => event.preventDefault()} onDrop={event => acceptDrop(event, target.id)}><span><b>{index + 1}.</b> {target.text}</span><div className={`matching-drop-slot ${assigned ? 'filled' : ''}`} role="status" aria-label={`${target.text}: ${assigned?.label ?? assigned?.text ?? 'empty answer area'}`}>{assigned?.label ?? assigned?.text ?? ''}</div></div>})}</div>
    const diagram = question.diagram_url && <div className="exam-workflow-diagram"><img src={question.diagram_url} alt="Machine learning workflow with empty module positions"/><div className="exam-diagram-drop-targets">{targets.map(target => { const assigned = items.find(item => item.id === values[target.id]); return <div key={target.id} role="status" aria-label={`${target.text}: ${assigned?.text ?? 'empty drop area'}`} className={`exam-diagram-drop-target ${assigned ? 'filled' : ''}`} style={{ left: `${target.x ?? 0}%`, top: `${target.y ?? 0}%`, width: `${target.width ?? 25}%`, height: `${target.height ?? 12}%` }} onDragOver={event => event.preventDefault()} onDrop={event => acceptDrop(event, target.id)}>{assigned?.text ?? ''}</div>})}</div></div>
    const workflowNodes = question.content?.workflow_nodes ?? []
    const hasWorkflowCoordinates = workflowNodes.some(node => typeof node.x === 'number' || typeof node.position === 'object')
    const canvasWidth = question.content?.workflow_width ?? 1000
    const canvasHeight = question.content?.workflow_height ?? 700
    const percent = (value: number | undefined, dimension: number) => value === undefined ? 50 : value <= 1 ? value * 100 : value <= 100 ? value : value / dimension * 100
    const nodeGeometry = workflowNodes.map((node, index) => {
      const position = node.position && typeof node.position === 'object' ? node.position : undefined
      const x = percent(node.x ?? position?.x, canvasWidth)
      const y = percent(node.y ?? position?.y, canvasHeight)
      const width = percent(node.width, canvasWidth)
      const height = percent(node.height, canvasHeight)
      return { node, index, x, y, width: node.width === undefined ? 26 : Math.min(80, width), height: node.height === undefined ? 10 : Math.min(40, height) }
    })
    const nodeName = (id: string) => workflowNodes.find(node => node.id === id)?.label ?? workflowNodes.find(node => node.id === id)?.text ?? id
    const workflowCanvas = <div className="exam-workflow-canvas" role="group" aria-label="Workflow answer area"><svg className="exam-workflow-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><marker id={`workflow-arrow-${question.id}`} markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#9aabba"/></marker></defs>{(question.content?.connections ?? []).map((edge, index) => { const from = nodeGeometry.find(item => item.node.id === edge.from); const to = nodeGeometry.find(item => item.node.id === edge.to); if (!from || !to) return null; const startX = from.x; const startY = from.y + from.height / 2; const endX = to.x; const endY = to.y - to.height / 2; const bend = (startY + endY) / 2; return <path key={`${edge.from}-${edge.to}-${index}`} d={`M ${startX} ${startY} C ${startX} ${bend}, ${endX} ${bend}, ${endX} ${endY}`} markerEnd={`url(#workflow-arrow-${question.id})`}/> })}</svg>{nodeGeometry.map(({ node, index, x, y, width, height }) => {
      if (node.kind === 'answer_slot') {
        const target = targets.find(item => item.id === node.id)
        const assigned = items.find(item => item.id === values[node.id])
        return <div key={node.id} className="exam-workflow-slot" style={hasWorkflowCoordinates ? { left: `${x}%`, top: `${y}%`, width: `${width}%`, height: `${height}%`, transform: 'translate(-50%,-50%)' } : undefined} onDragOver={event => event.preventDefault()} onDrop={event => acceptDrop(event, node.id)}><span>Drop module here</span><b>{assigned?.label ?? assigned?.text ?? target?.text ?? `Module position ${index + 1}`}</b></div>
      }
      return <div key={node.id} className="exam-workflow-fixed" style={hasWorkflowCoordinates ? { left: `${x}%`, top: `${y}%`, width: `${width}%`, height: `${height}%`, transform: 'translate(-50%,-50%)' } : undefined}>{node.label ?? node.text ?? 'Workflow step'}</div>
    })}</div>
    const workflowArea = hasWorkflowCoordinates ? workflowCanvas : <div className="exam-workflow-nodes">{workflowNodes.map((node, index) => node.kind === 'answer_slot' ? <div key={node.id} className="exam-workflow-slot" onDragOver={event => event.preventDefault()} onDrop={event => acceptDrop(event, node.id)}><span>Drop module here</span><b>{items.find(item => item.id === values[node.id])?.label ?? items.find(item => item.id === values[node.id])?.text ?? node.label ?? node.text ?? `Module position ${index + 1}`}</b></div> : <div key={node.id} className="exam-workflow-fixed">{node.label ?? node.text ?? 'Workflow step'}</div>)}{question.content?.connections?.length ? <div className="exam-workflow-connections">{question.content.connections.map((edge, index) => <span key={`${edge.from}-${edge.to}-${index}`}>{nodeName(edge.from)} → {nodeName(edge.to)}</span>)}</div> : null}</div>
    return <div className={`matching-answer-list ${question.diagram_url || workflow ? 'has-workflow-diagram' : ''}`}><div className="matching-workspace"><section className="matching-modules-pane"><h3>{question.content?.item_bank_label ?? (workflow ? 'Modules' : 'Available options')}</h3>{question.content?.reuse_rule && <p>{question.content.reuse_rule}</p>}{!question.content?.reuse_rule && question.content?.reuse_items && <p>An item may be used more than once.</p>}{itemBank}</section><section className="matching-answer-pane"><h3>{question.content?.answer_area_label ?? 'Answer Area'}</h3>{workflow ? workflowArea : question.diagram_url ? diagram : textTargets}</section></div></div>
  }
  const selected = typeof response === 'string' ? response : ''
  return <div className="exam-pdf-choice-list" role="radiogroup" aria-label="Answer options">{question.options.map((option, optionIndex) => <label className="exam-pdf-choice" key={option.id}><input type="radio" name={`answer-${question.id}`} checked={selected === option.id} onChange={() => onChange(option.id)}/><span className="exam-pdf-choice-label">{option.choice_label ?? String.fromCharCode(65 + optionIndex)}.</span><span>{option.text}</span></label>)}</div>
}

function HtmlQuestionContent({ html, response, onChange }: { html: string; response: QuestionResponse | undefined; onChange: (response: QuestionResponse) => void }) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = root.current
    if (!element) return
    const values = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
    element.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[data-response-id], select[data-response-id], input[data-option-id], input[data-statement-id], select[data-statement-id], input[name], select[name]').forEach(control => {
      if (control instanceof HTMLInputElement && !['radio', 'checkbox', 'text', 'number'].includes(control.type)) return
      const key = control.dataset.responseId ?? control.dataset.statementId ?? control.name ?? 'answer'
      const value = values[key]
      const answerValue = control.dataset.optionId ?? control.value
      if (control instanceof HTMLInputElement && (control.type === 'radio' || control.type === 'checkbox')) {
        control.checked = Array.isArray(value) ? value.includes(answerValue) : value === answerValue
      } else control.value = typeof value === 'string' ? value : ''
    })
    element.querySelectorAll<HTMLElement>('[data-drop-target-id]').forEach(target => {
      const targetId = target.dataset.dropTargetId ?? ''
      const selected = values[targetId]
      const marker = target.querySelector<HTMLElement>('[data-drop-value]')
      if (marker) marker.textContent = typeof selected === 'string'
        ? element.querySelector<HTMLElement>(`[data-drag-item-id="${CSS.escape(selected)}"]`)?.textContent?.trim() ?? ''
        : ''
    })
  }, [html, response])
  useEffect(() => {
    const element = root.current
    if (!element) return
    const collect = () => {
      const next: Record<string, string | string[]> = {}
      element.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[data-response-id], select[data-response-id], input[data-option-id], input[data-statement-id], select[data-statement-id], input[name], select[name]').forEach(control => {
        if (control instanceof HTMLInputElement && !['radio', 'checkbox', 'text', 'number'].includes(control.type)) return
        const key = control.dataset.responseId ?? control.dataset.statementId ?? control.name ?? 'answer'
        const answerValue = control.dataset.optionId ?? control.value
        if (!key) return
        if (control instanceof HTMLInputElement && control.type === 'radio') {
          if (control.checked) next[key] = answerValue
        } else if (control instanceof HTMLInputElement && control.type === 'checkbox') {
          const existing = Array.isArray(next[key]) ? next[key] as string[] : []
          if (control.checked) next[key] = [...existing, answerValue]
          else if (existing.length) next[key] = existing.filter(value => value !== answerValue)
        } else if (control.value) next[key] = control.value
      })
      return next
    }
    const change = () => onChange(collect())
    const submitForm = (event: Event) => event.preventDefault()
    const dragStart = (event: DragEvent) => {
      const item = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-drag-item-id]')
      if (item?.dataset.dragItemId) event.dataTransfer?.setData('text/plain', item.dataset.dragItemId)
    }
    const dragOver = (event: DragEvent) => {
      if ((event.target as HTMLElement | null)?.closest('[data-drop-target-id]')) event.preventDefault()
    }
    const drop = (event: DragEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-drop-target-id]')
      const itemId = event.dataTransfer?.getData('text/plain')
      const targetId = target?.dataset.dropTargetId
      if (!target || !targetId || !itemId) return
      event.preventDefault()
      const values = root.current?.querySelector<HTMLElement>(`[data-drag-item-id="${CSS.escape(itemId)}"]`)
      const previous = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
      onChange({ ...previous, ...collect(), [targetId]: itemId })
      const slot = target.querySelector<HTMLElement>('[data-drop-value]')
      if (slot) slot.textContent = values?.textContent?.trim() ?? ''
    }
    const hotspotClick = (event: Event) => {
      const hotspot = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-hotspot-id]')
      if (!hotspot?.dataset.hotspotId) return
      const previous = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
      const values = collect()
      onChange({ ...previous, ...values, hotspot: hotspot.dataset.hotspotId })
    }
    element.addEventListener('change', change)
    element.addEventListener('input', change)
    element.addEventListener('dragstart', dragStart)
    element.addEventListener('dragover', dragOver)
    element.addEventListener('drop', drop)
    element.addEventListener('click', hotspotClick)
    element.addEventListener('submit', submitForm)
    return () => {
      element.removeEventListener('change', change)
      element.removeEventListener('input', change)
      element.removeEventListener('dragstart', dragStart)
      element.removeEventListener('dragover', dragOver)
      element.removeEventListener('drop', drop)
      element.removeEventListener('click', hotspotClick)
      element.removeEventListener('submit', submitForm)
    }
  }, [html, onChange])
  return <div className="exam-html-question" ref={root} dangerouslySetInnerHTML={{ __html: html }}/>
}
