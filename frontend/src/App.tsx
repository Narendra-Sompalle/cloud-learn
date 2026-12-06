import { CartoonProvider } from './adventure/CartoonState'
import CartoonStudio from './adventure/CartoonStudio'
import LessonToolbar from './adventure/LessonToolbar'
import AdventureProfile from './adventure/AdventureProfile'
import PageIntro from './adventure/PageIntro'
import AdventureShell from './adventure/AdventureShell'
import AdventureDashboard from './adventure/AdventureDashboard'
import AdventurePath from './adventure/AdventurePath'
import AdventureQuiz from './adventure/AdventureQuiz'
import type { QuizResult } from './adventure/types'
import { AdventureProvider } from './adventure/AdventureState'
import type { AdventureScreen as Screen } from './adventure/types'
import LearnerProfileScreen, { OwnFollowSummary } from './LearnerProfile'
import ChallengeNotifications from './ChallengeNotifications'
import CertificateShare from './CertificateShare'
import CertificateArtwork, { CertificateDownload } from './CertificateArtwork'
import CourseCompletionScreen from './CourseCompletionScreen'
import SectionRewardCelebration, { earnedSectionReward, type SectionReward } from './SectionRewardCelebration'
import { earnedCertificate, hasCourseProgress, requiredLessonsComplete } from './courseCompletion'
import MarkdownMessage from './MarkdownMessage'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, Award, BookOpen, BrainCircuit, Check, CheckCircle2, ChevronRight, Clock3, Cloud, Database, GraduationCap, GripVertical, ListChecks, Map, MessageCircle, RefreshCw, Search, Send, ShieldCheck, X } from 'lucide-react'
import { examDraftKey, getCatalog, getCourseCertificates, getLearnerProgress, topicStatus, certificateFromFinalExam, recoverCompletedCourseCertificates } from './service'
import { api, ApiError, isAiUsageSummary, type AccountUser, type AiUsageSummary, type ApiRecord, type CertificationRecommendation } from './api'
import type { Certification, CertificationJourney, CourseCertificate, LearnerProgress, Provider, Question, Topic, TopicStatus } from './types'
import LoginScreen from './LoginScreen'
import AdminInvitation from './AdminInvitation'
import AccountDeletion from './AccountDeletion'
import PracticeTestSection from './PracticeTest'
import QuizChallenges from './QuizChallenges'
import ActiveUsers from './ActiveUsers'
import ChallengesSection from './ChallengesSection'
import { activeDuelApi } from './activeDuelApi'
import Discussions from './Discussions'
import CoinLeaderboard, { CoinWalletPanel } from './Coins'
import { coinsChanged } from './coinApi'
import type { LevelVoucherReward } from './coinApi'
import LevelRewardCelebration from './LevelRewardCelebration'
import { useApiConnection } from './apiConnection'
import type { ChallengePerson } from './challengeApi'
import LearnerFeatures from './LearnerFeatures'
import AdminArea from './AdminArea'
import PremiumSubscription from './PremiumSubscription'
import PremiumAssessmentHistory from './PremiumAssessmentHistory'
import { premiumReturnLink } from './assessmentReview'
import { safeLessonPreviewDocument } from './safeHtml'
import OfflineLessons, { DeviceLessonLibrary } from './OfflineLessons'
import PublicLanding from './PublicLanding'
import { clearOfflineLessons, listOfflineLessons, markOfflineLessonsStale, refreshOfflineLessons, saveOfflineLesson, type OfflineLesson } from './offlineLessons'
import { topicIsUnlocked } from './topicAccess'

const screenPaths: Partial<Record<Screen, string>> = {
  dashboard: '/', challenges: '/quiz-challenges',
  'active-users': '/active-users', leaderboard: '/leaderboard', discussions: '/discussions',
  'mock-test': '/practice-arena', 'certification-paths': '/certifications',
  profile: '/profile', settings: '/settings',
}
const screenForPath = (path: string): Screen | null => {
  if (/^\/discussions(?:\/[^/]+)?\/?$/.test(path)) return 'discussions'
  if (path === '/explore-tracks') return 'dashboard'
  return Object.entries(screenPaths).find(([, route]) => route === path)?.[0] as Screen | undefined ?? null
}
const recordList = (value: any): any[] => Array.isArray(value) ? value : ['items', 'data', 'providers', 'paths', 'journeys', 'credentials', 'pathways', 'questions', 'attempts', 'certifications'].map(key => value?.[key]).find(Array.isArray) ?? []
const credentialCode = (value: any): string => String(value?.exam_code ?? value?.credential_code ?? value?.certificate_number ?? value?.code ?? value?.exam_id ?? '')
const aiUnavailableMessage = (usage: AiUsageSummary) => {
  if (usage.block_reason === 'AI_TOKEN_LIMIT_REACHED') {
    const reset = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(usage.period_end))
    return `Your daily reading AI allowance is used. It resets ${reset}.`
  }
  return usage.block_reason
    ? `Study help is unavailable: ${usage.block_reason}`
    : 'Study help is temporarily unavailable. Try again later.'
}
const PASS = 70
const EMPTY_LEARNER_PROGRESS: LearnerProgress = { activePathId: '', topicStatus: {}, savedTopics: [], attempts: [], activity: [] }
const pathPercent = (path: Certification, progress: LearnerProgress) => path.topics.length ? Math.round(path.topics.filter(topic => topicStatus(progress, path.id, topic.id) === 'Mastered').length / path.topics.length * 100) : 0
const pathTopicsComplete = requiredLessonsComplete
const nextPathAfterCertificate = (catalog: Certification[], progress: LearnerProgress, certificates: CourseCertificate[], completedPathId: string) => {
  const completed = new Set([...certificates.map(certificate => certificate.pathId), ...catalog.filter(path => pathTopicsComplete(path, progress)).map(path => path.id)])
  const remaining = catalog.filter(path => !completed.has(path.id))
  const started = remaining.filter(path => path.id === progress.activePathId || progress.attempts.some(attempt => attempt.pathId === path.id) || path.topics.some(topic => topicStatus(progress, path.id, topic.id) !== 'Not started'))
  if (started.length) return started.sort((a, b) => pathPercent(b, progress) - pathPercent(a, progress) || catalog.indexOf(a) - catalog.indexOf(b))[0]
  const completedIndex = catalog.findIndex(path => path.id === completedPathId)
  return [...remaining].sort((a, b) => {
    const ai = catalog.indexOf(a), bi = catalog.indexOf(b)
    return ((ai - completedIndex - 1 + catalog.length) % catalog.length) - ((bi - completedIndex - 1 + catalog.length) % catalog.length)
  })[0] ?? null
}
function App() {
  const [route, setRoute] = useState(() => window.location.pathname)
  const previousRoute = useRef(route)
  const examLocation = useRef<string | null>(null)
  const [examFocused, setExamFocused] = useState(false)
  const handleExamFocus = useCallback((focused: boolean) => {
    examLocation.current = focused ? window.location.pathname + window.location.search : null
    setExamFocused(focused)
  }, [])
  useEffect(() => {
    const onPop = () => {
      if (examLocation.current) {
        window.history.pushState({}, '', examLocation.current)
        window.dispatchEvent(new Event('cloudpath:exam-navigation'))
        return
      }
      setRoute(window.location.pathname)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const navigate = (path: string) => {
    if (examLocation.current) return
    if (window.location.pathname !== path) window.history.pushState({}, '', path)
    setRoute(path)
  }
  const [account, setAccount] = useState<AccountUser | null>(null)
  const [challengePrefill, setChallengePrefill] = useState<{ courseId: string; person: ChallengePerson } | null>(null)
  const online = useApiConnection()
  const [offlineLearnerId, setOfflineLearnerId] = useState(() => { try { return localStorage.getItem('cloudpath-offline-learner') ?? '' } catch { return '' } })
  const [offlineLessonCount, setOfflineLessonCount] = useState(0)
  const [offlineReadingTopic, setOfflineReadingTopic] = useState<string | null>(null)
  const [offlineLessonIds, setOfflineLessonIds] = useState<string[]>([])
  const [offlineLessonRows, setOfflineLessonRows] = useState<OfflineLesson[]>([])
  const [offlineSavingId, setOfflineSavingId] = useState('')
  const [offlineSaveError, setOfflineSaveError] = useState('')
  const [signedOutView, setSignedOutView] = useState<'auto' | 'signin' | 'offline'>('auto')
  const [authReady, setAuthReady] = useState(false)
  const displayName = account?.display_name?.trim() || account?.email.split('@')[0] || ''
  const [catalog, setCatalog] = useState<Certification[]>([])
  const [catalogRefreshing, setCatalogRefreshing] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [progress, setProgress] = useState<LearnerProgress | null>(null)
  const [screen, setScreen] = useState<Screen>('dashboard')
  useEffect(() => {
    if (!account?.learner_id || account.is_admin || ['/practice-arena', '/settings', '/admin/invite'].includes(window.location.pathname)) return
    try {
      if (localStorage.getItem(examDraftKey(account.learner_id))) {
        navigate('/practice-arena')
        setScreen('mock-test')
      }
    } catch { /* The exam expiry worker can still finalize the server checkpoint. */ }
  }, [account?.learner_id, account?.is_admin])
  const exploreCoursesScroll = useRef(false)
  const pendingPublicCoursePath = useRef('')
  if (!pendingPublicCoursePath.current) { try { pendingPublicCoursePath.current = sessionStorage.getItem('cloudpath-pending-course-path') ?? '' } catch { /* Course return navigation can still be stored in memory. */ } }
  const learnerProfileRoute = route.match(/^\/learners\/([a-f0-9]{32})\/?$/)
  useEffect(() => { if (learnerProfileRoute) setScreen('learner-profile'); else setScreen(current => current === 'learner-profile' ? 'leaderboard' : current) }, [route])
  const discussionRoute = route.match(/^\/discussions(?:\/([^/]+))?\/?$/)
  useEffect(() => { if (route.startsWith('/discussions')) setScreen('discussions') }, [route])
  useEffect(() => {
    if (route === '/explore-tracks') {
      setScreen('dashboard')
      navigate('/')
      return
    }
    const routedScreen = screenForPath(route)
    if (routedScreen) setScreen(routedScreen)
  }, [route])
  useEffect(() => {
    if (!exploreCoursesScroll.current || screen !== 'dashboard') return
    requestAnimationFrame(() => document.getElementById('learn-explore-catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
    exploreCoursesScroll.current = false
  }, [screen, route])
  const [pathId, setPathId] = useState('aws-practitioner')
  const [pathReturnScreen, setPathReturnScreen] = useState<Screen>('dashboard')
  const [topicId, setTopicId] = useState('cloud-storage')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [provider, setProvider] = useState('All providers')
  const [level, setLevel] = useState('All levels')
  const [search, setSearch] = useState('')
  const [qIndex, setQIndex] = useState(0)
  const [selected, setSelected] = useState<number | null>(null)
  const [answers, setAnswers] = useState<{ question: Question; choice: number; correct: boolean; explanation: string | null; choiceFeedback: { option_id: string; explanation: string }[] }[]>([])
  const [quizSubmitting, setQuizSubmitting] = useState(false)
  const quizSubmittingRef = useRef(false)
  const [result, setResult] = useState<QuizResult | null>(null)
  const [, setSimpleOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [chatWidth, setChatWidth] = useState(390)
  const [chatPrompt, setChatPrompt] = useState<{ id: number; topicId: string; prompt: string } | null>(null)
  useEffect(() => { if (screen !== 'lesson') { setChatOpen(false); setChatPrompt(null) } }, [screen])
  const [notice, setNotice] = useState('')
  const [sectionReward, setSectionReward] = useState<SectionReward | null>(null)
  const [dashboardData, setDashboardData] = useState<any>(null)
  const [dashboardError, setDashboardError] = useState('')
  const [challengeOpenId, setChallengeOpenId] = useState('')
  const [aiUsage, setAiUsage] = useState<AiUsageSummary | null>(null)
  const [aiUsageError, setAiUsageError] = useState('')
  const aiUsageRequest = useRef(0)
  const [learnerId, setLearnerId] = useState('')
  const [courseCertificates, setCourseCertificates] = useState<CourseCertificate[]>([])
  const [credentialRecommendations, setCredentialRecommendations] = useState<CertificationRecommendation[]>([])
  const [externalCertifications, setExternalCertifications] = useState<any[]>([])
  const [quizRemoteId, setQuizRemoteId] = useState('')
  const [quizAttemptId, setQuizAttemptId] = useState('')
  const [quizError, setQuizError] = useState('')
  const [quizPassPercent, setQuizPassPercent] = useState(PASS)
  const [courseExamPathId, setCourseExamPathId] = useState('')
  const path = catalog.find(p => p.id === pathId) ?? catalog[0]
  const topic = path?.topics.find(t => t.id === topicId) ?? path?.topics[0]
  const isCourseComplete = (course: Certification) => !!progress && pathTopicsComplete(course, progress)
  const issueCertificate = async (certificate: CourseCertificate) => {
    const updatedCertificates = [certificate, ...courseCertificates.filter(item => item.id !== certificate.id && item.pathId !== certificate.pathId)]
    setCourseCertificates(updatedCertificates)
    setNotice('Certificate issued and saved to your profile')
    if (learnerId) {
      try {
        const [savedCertificates, recommendations] = await Promise.all([getCourseCertificates(learnerId), api.certificationRecommendations(learnerId)])
        setCourseCertificates(savedCertificates)
        setCredentialRecommendations(recommendations)
      } catch { /* The certificate returned by the API remains visible if a follow-up refresh fails. */ }
    }
    if (progress) {
      const next = nextPathAfterCertificate(catalog, progress, updatedCertificates, certificate.pathId)
      if (next) {
        setPathId(next.id)
        setProgress(current => current ? { ...current, activePathId: next.id } : current)
        if (learnerId) void api.setActivePath(learnerId, next.id).then(async () => { setProgress(await getLearnerProgress(learnerId)); await loadDashboard(learnerId, next.id) }).catch(reason => setDashboardError(reason instanceof Error ? reason.message : 'Could not update your next learning path.'))
      }
    }
  }
  const overall = useMemo(() => progress && catalog.length ? Math.round(catalog.flatMap(c => c.topics.map(t => topicStatus(progress, c.id, t.id))).filter(s => s === 'Mastered').length / catalog.reduce((n, c) => n + c.topics.length, 0) * 100) : 0, [progress, catalog])

  const loadDashboard = async (id: string, preferredPathId?: string) => {
    try { const data = await api.dashboard(id, { timezone_offset_minutes: -new Date().getTimezoneOffset(), goal_days: 4, activity_limit: 10 }); setDashboardData(data); setDashboardError(''); const active = preferredPathId ?? data.active_path_id; if (active) setPathId(active) }
    catch (reason) { setDashboardError(reason instanceof Error ? reason.message : 'Could not load your dashboard.') }
  }
  const refreshCatalog = async () => {
    setCatalogRefreshing(true); setCatalogError('')
    try {
      const latest = await getCatalog()
      setCatalog(latest)
      if (latest.length && !latest.some(item => item.id === pathId)) setPathId(latest[0].id)
    } catch (reason) {
      setCatalogError(reason instanceof Error ? reason.message : 'Could not refresh learning paths from Cloud Learning.')
    } finally { setCatalogRefreshing(false) }
  }
  useEffect(() => {
    if (screen !== 'catalog' || !learnerId) return
    void refreshCatalog()
  }, [screen, learnerId])
  const refreshAiUsage = useCallback(async (id?: string) => {
    if (!id) return
    const request = ++aiUsageRequest.current
    try {
      const usage: unknown = await api.aiUsage(id)
      if (request !== aiUsageRequest.current) return
      if (!isAiUsageSummary(usage)) throw new Error('Study help is temporarily unavailable.')
      setAiUsage(usage)
      setAiUsageError('')
    } catch (reason) {
      if (request !== aiUsageRequest.current) return
      setAiUsage(null)
      setAiUsageError(reason instanceof Error ? reason.message : 'Could not check whether study help is available.')
    }
  }, [])
  const refreshSubscriptionAccess = useCallback(() => {
    void refreshAiUsage(account?.learner_id)
  }, [account?.learner_id, refreshAiUsage])
  const reload = async (user: AccountUser | null = account) => { if (!user) return; setLoading(true); setError(''); try { const id = user.learner_id; const catalogPromise = getCatalog(); let [c, p, savedCertificates, vendorCerts] = await Promise.all([catalogPromise, getLearnerProgress(id, catalogPromise), getCourseCertificates(id), api.certifications(id)]); savedCertificates = await recoverCompletedCourseCertificates(id, c, p, savedCertificates); setCatalog(c); setCourseCertificates(savedCertificates); setExternalCertifications(recordList(vendorCerts)); void api.certificationRecommendations(id).then(setCredentialRecommendations).catch(() => setCredentialRecommendations([])); setLearnerId(id); setOfflineLearnerId(id); try { localStorage.setItem('cloudpath-offline-learner', id) } catch { /* Offline access remains scoped in IndexedDB for this session. */ } void listOfflineLessons(id).then(rows => { setOfflineLessonRows(rows); setOfflineLessonIds(rows.map(row => row.topicId)); setOfflineLessonCount(rows.length) }).catch(() => {}); let nextProgress = p; let preferredPathId = c.some(item => item.id === p.activePathId) ? p.activePathId : c[0]?.id ?? ''; const activePath = c.find(item => item.id === preferredPathId); if (activePath && (savedCertificates.some(certificate => certificate.pathId === preferredPathId) || pathTopicsComplete(activePath, p))) { const next = nextPathAfterCertificate(c, p, savedCertificates, preferredPathId); if (next) { preferredPathId = next.id; nextProgress = { ...p, activePathId: next.id }; try { await api.setActivePath(id, next.id) } catch { /* Keep showing saved progress if the active-path update fails. */ } } } setProgress(nextProgress); setPathId(preferredPathId); await loadDashboard(id, preferredPathId); try { await refreshOfflineLessons(id, c); const rows = await listOfflineLessons(id); setOfflineLessonRows(rows); setOfflineLessonIds(rows.map(row => row.topicId)); setOfflineLessonCount(rows.length) } catch { await markOfflineLessonsStale(id).catch(() => {}) } } catch (reason) { void markOfflineLessonsStale(user.learner_id).then(() => listOfflineLessons(user.learner_id)).then(rows => { setOfflineLessonRows(rows); setOfflineLessonIds(rows.map(row => row.topicId)); setOfflineLessonCount(rows.length) }).catch(() => {}); setError(reason instanceof Error ? reason.message : 'We couldn’t load your learning data. Please try again.')} finally { setLoading(false) } }
  useEffect(() => {
    const leavingAdmin = previousRoute.current === '/admin' && route !== '/admin'
    previousRoute.current = route
    if (!account?.is_admin || ['/admin', '/admin/invite'].includes(route)) return
    if (leavingAdmin || (!loading && !progress && !error)) void reload(account)
  }, [route, account?.id, account?.is_admin, loading, progress, error])
  useEffect(() => {
    let pendingLogout = false
    try { pendingLogout = localStorage.getItem('cloudpath-pending-logout') === 'true' } catch { /* Session restoration still follows the server cookie. */ }
    if (pendingLogout) {
      void api.logout().then(() => { try { localStorage.removeItem('cloudpath-pending-logout') } catch { /* The next authenticated sign-in can clear the marker. */ } }).catch(reason => { if (reason instanceof ApiError && reason.status === 401) { try { localStorage.removeItem('cloudpath-pending-logout') } catch { /* No usable session remains. */ } } }).finally(() => { setAccount(null); setLoading(false); setAuthReady(true) })
      return
    }
    void api.me().then(async user => {
      setAccount(user)
      if (window.location.pathname === '/admin') {
        if (!user.is_admin) navigate('/')
        else setLoading(false)
      } else if (['/subscribe', '/test-history'].includes(window.location.pathname)) {
        void reload(user)
      } else {
        await reload(user)
      }
    }).catch(reason => { setAccount(null); setLoading(false); if (!(reason instanceof ApiError) || reason.status !== 401) { setError(reason instanceof Error ? reason.message : 'Could not restore your session.') } }).finally(() => setAuthReady(true))
  }, [])
  useEffect(() => {
    if (offlineLearnerId) void listOfflineLessons(offlineLearnerId).then(rows => { setOfflineLessonRows(rows); setOfflineLessonIds(rows.map(row => row.topicId)); setOfflineLessonCount(rows.length) }).catch(() => {})
  }, [])
  useEffect(() => { const onContentUpdated = () => { if (account) void reload(account) }; window.addEventListener('cloudpath:content-updated', onContentUpdated); return () => window.removeEventListener('cloudpath:content-updated', onContentUpdated) }, [account])
  useEffect(() => { const onOtherTabUpdate = (event: StorageEvent) => { if (event.key === 'cloudpath:content-updated') window.dispatchEvent(new Event('cloudpath:content-updated')) }; window.addEventListener('storage', onOtherTabUpdate); return () => window.removeEventListener('storage', onOtherTabUpdate) }, [])
  useEffect(() => { const onUnauthorized = () => clearAccount(); window.addEventListener('cloudpath:unauthorized', onUnauthorized); return () => window.removeEventListener('cloudpath:unauthorized', onUnauthorized) }, [])
  useEffect(() => {
    const id = account?.learner_id
    if (!id) { setAiUsage(null); setAiUsageError(''); return }
    const refresh = () => {
      if (document.visibilityState === 'visible') void refreshAiUsage(id)
    }
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      ++aiUsageRequest.current
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [account?.learner_id, refreshAiUsage])
  useEffect(() => {
    if (!account || account.is_admin || !learnerId || !online) return
    let live = true
    let refreshing = false
    const heartbeat = async () => {
      if (!live || refreshing) return
      refreshing = true
      try { await activeDuelApi.presence() }
      catch { /* The next heartbeat or notification connection can retry. */ }
      finally { refreshing = false }
    }
    const visible = () => { if (document.visibilityState === 'visible') void heartbeat() }
    void heartbeat()
    const timer = window.setInterval(() => { void heartbeat() }, 15_000)
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('focus', visible)
    return () => { live = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', visible); window.removeEventListener('focus', visible) }
  }, [account?.id, account?.is_admin, learnerId, online])
  useEffect(() => {
    if (screen !== 'dashboard' || !progress || !path) return
    const currentIsComplete = courseCertificates.some(certificate => certificate.pathId === path.id) || pathTopicsComplete(path, progress)
    if (!currentIsComplete) return
    const next = nextPathAfterCertificate(catalog, progress, courseCertificates, path.id)
    if (!next || next.id === path.id) return
    setPathId(next.id)
    setProgress(current => current ? { ...current, activePathId: next.id } : current)
    if (learnerId) void api.setActivePath(learnerId, next.id).catch(reason => setDashboardError(reason instanceof Error ? reason.message : 'Could not update your active learning path.'))
  }, [screen, path?.id, progress, courseCertificates, catalog, learnerId])
  useEffect(() => { document.documentElement.removeAttribute('data-theme'); try { localStorage.removeItem('cloudpath-theme') } catch { /* The obsolete preference is ignored if storage is unavailable. */ } }, [])
  useEffect(() => { if (!notice) return; const timer = window.setTimeout(() => setNotice(''), 2400); return () => window.clearTimeout(timer) }, [notice])

  const persistTopicStatus = (pathKey: string, topicKey: string, status: 'learning' | 'needs_review' | 'mastered', keepCourse = false) => {
    const displayStatus: TopicStatus = status === 'mastered' || progress?.topicStatus[`${pathKey}:${topicKey}`] === 'Mastered' ? 'Mastered' : status === 'needs_review' ? 'Needs review' : 'Learning'
    setProgress(current => current ? { ...current, topicStatus: { ...current.topicStatus, [`${pathKey}:${topicKey}`]: displayStatus } } : current)
    if (!learnerId) return
    void api.setTopicStatus(learnerId, pathKey, topicKey, status).then(async () => { setProgress(await getLearnerProgress(learnerId)); await loadDashboard(learnerId, keepCourse ? pathKey : undefined) }).catch(reason => setDashboardError(reason instanceof Error ? reason.message : 'Could not update topic progress.'))
  }
  const saveLessonPosition = (targetPathId: string, targetTopicId: string) => {
    if (!learnerId) return
    void api.updateResume(learnerId, { path_id: targetPathId, topic_id: targetTopicId, activity_type: 'lesson', state: 'in_progress' })
      .catch(() => {})
  }
  const openTopic = (id: string) => {
    if (!path || !progress) return
    if (!topicIsUnlocked(path, id, progress)) {
      setNotice('Pass the previous topic quiz to unlock this lesson.')
      return
    }
    setTopicId(id)
    setChatOpen(false)
    setChatPrompt(null)
    setSimpleOpen(false)
    setResult(null)
    setScreen('lesson')
    window.scrollTo({ top: 0, behavior: 'instant' })

    const status = topicStatus(progress, path.id, id)
    // Reading a completed topic must leave the learner's current place intact.
    if (status === 'Mastered' || earnedCertificate(courseCertificates, path.id)) return
    saveLessonPosition(path.id, id)
    if (status === 'Not started') persistTopicStatus(path.id, id, 'learning')
  }
  const loadTopicQuiz = async (targetPath: Certification, targetTopic: Topic, requestedQuizId?: string, resumeIndex = 0, savedAnswers: ApiRecord[] = [], attemptId = '') => {
    if (!progress || !topicIsUnlocked(targetPath, targetTopic.id, progress)) { setNotice('Pass the previous topic quiz to unlock this stop.'); setScreen('path'); return }
    setPathId(targetPath.id); setTopicId(targetTopic.id); setQIndex(0); setSelected(null); setAnswers([]); setResult(null); setQuizError(''); setQuizRemoteId(''); setQuizAttemptId(attemptId); setQuizPassPercent(PASS); setScreen('quiz')
    try {
      const published = requestedQuizId ? [{ id: requestedQuizId }] : recordList(await api.quizzes({ topic_id: targetTopic.id }))
      if (!published.length) { setQuizError('No published quiz is available for this topic yet.'); return }
      const selectedQuizId = String(published[0].id ?? published[0].quiz_id)
      const detail = await api.quiz(selectedQuizId)
      const questions = recordList(detail.questions)
      if (!questions.length) { setQuizError('This quiz has no published questions yet.'); return }
      setQuizPassPercent(Number(detail.pass_percent ?? published[0].pass_percent ?? PASS))
      const normalized: Question[] = questions.map((question: any) => { const options = recordList(question.options); return { id: String(question.id ?? question.question_id), kind: question.kind === 'scenario' ? 'Scenario' : 'Multiple choice', prompt: question.prompt ?? question.question_text ?? question.text ?? '', concept: question.concept ?? '', options: options.map((option: any) => typeof option === 'string' ? option : option.option_text ?? option.text ?? option.label ?? option.content ?? ''), optionIds: options.map((option: any) => String(typeof option === 'string' ? '' : option.id ?? option.option_id ?? '')), answer: -1, explanation: '' } })
      setQuizRemoteId(String(detail.id ?? detail.quiz_id ?? selectedQuizId))
      setQIndex(Math.min(Math.max(0, Number(resumeIndex) || 0), normalized.length - 1))
      const restoredAnswers = savedAnswers.flatMap((saved: any) => {
        const question = normalized.find(item => item.id === String(saved.question_id ?? ''))
        const choice = question?.optionIds?.findIndex(id => id === String(saved.selected_option_id ?? saved.option_id ?? '')) ?? -1
        return question && choice >= 0 ? [{ question, choice, correct: false, explanation: null, choiceFeedback: [] }] : []
      })
      setAnswers(restoredAnswers)
      setCatalog(current => current.map(course => course.id !== targetPath.id ? course : { ...course, topics: course.topics.map(item => item.id !== targetTopic.id ? item : { ...item, questions: normalized }) }))
    } catch (reason) { setQuizError(reason instanceof Error ? reason.message : 'Could not load this quiz.') }
  }
  const startQuiz = () => { if (path && topic) void loadTopicQuiz(path, topic) }
  const submitAnswer = () => { if (quizSubmittingRef.current || selected === null || !topic) return; const question = topic.questions[qIndex]; const next = answers.length === topic.questions.length ? answers : [...answers, { question, choice: selected, correct: false, explanation: null, choiceFeedback: [] }]; setAnswers(next); if (qIndex < topic.questions.length - 1) { setQIndex(qIndex + 1); setSelected(null); return } quizSubmittingRef.current = true; setQuizError(""); setQuizSubmitting(true); void api.submitQuiz(quizRemoteId, learnerId, { path_id: path.id, ...(quizAttemptId ? { attempt_id: quizAttemptId } : {}), answers: next.map(a => ({ question_id: a.question.id, option_id: a.question.optionIds?.[a.choice] })) }).then(response => { coinsChanged(); const awardedCoins = earnedSectionReward(response.passed, response.xp_awarded); const rawLevelReward = response.level_reward; const levelReward = rawLevelReward && typeof rawLevelReward === 'object' ? rawLevelReward as unknown as LevelVoucherReward : null; if (awardedCoins) { const topicIndex = path.topics.findIndex(item => item.id === topic.id); setNotice(''); setSectionReward({ pathId: path.id, topicTitle: topic.title, xp: awardedCoins, levelReward, nextTopicId: path.topics[topicIndex + 1]?.id ?? null, courseComplete: Boolean(response.certificate) || path.topics.every(item => item.id === topic.id || progress && topicStatus(progress, path.id, item.id) === 'Mastered') }); } if (response.certificate) { const certificate = certificateFromFinalExam(response.certificate, learnerId); setCourseCertificates(current => [certificate, ...current.filter(item => item.pathId !== certificate.pathId)]); if (!awardedCoins) setNotice('Course completed. Your certificate is saved in Profile.'); } const passed = Boolean(response.passed); const score = Number(response.score ?? 0); const total = Number(response.total_questions ?? response.total ?? next.length); const passPercent = Number(response.pass_percent ?? quizPassPercent); const review = recordList(response.answer_review ?? response.answers); setAnswers(next.map((a, index) => { const item = review.find((entry: any) => String(entry.question_id ?? entry.id) === a.question.id) ?? review[index] ?? {}; const correctId = item.correct_option_id ?? item.correct_option?.id; const correctIndex = a.question.optionIds?.findIndex(id => id === String(correctId)) ?? -1; const explanation = typeof item.explanation === 'string' ? item.explanation : null; const choiceFeedback = Array.isArray(item.choice_feedback) ? item.choice_feedback.map((entry: any) => ({ option_id: String(entry.option_id ?? ''), explanation: String(entry.explanation ?? '') })) : []; return { ...a, correct: Boolean(item.correct ?? item.is_correct), explanation, choiceFeedback, question: { ...a.question, answer: correctIndex, explanation: explanation ?? '' } } })); const concepts = review.filter((item: any) => item.correct === false || item.is_correct === false).map((item: any) => item.concept ?? 'Review this answer'); setResult({ score, total, passed, passPercent, concepts, attemptId: String(response.attempt_id ?? ''), reviewAvailable: response.review_available === true, summaryAvailable: response.summary_available !== false }); setScreen('quiz'); if (response.summary_available !== false) persistTopicStatus(path.id, topic.id, passed ? 'mastered' : 'needs_review', true); else void getLearnerProgress(learnerId, Promise.resolve(catalog)).then(setProgress).catch(() => {}) }).catch(reason => setQuizError(reason instanceof Error ? reason.message : 'Could not submit your quiz.')).finally(() => { quizSubmittingRef.current = false; setQuizSubmitting(false) }) }
  const choosePath = (id: string) => { setPathReturnScreen(screen === 'profile' ? 'profile' : 'dashboard'); if (earnedCertificate(courseCertificates, id)) { setPathId(id); setScreen('path'); return } setPathId(id); setProgress(current => current ? { ...current, activePathId: id } : current); if (learnerId) void api.setActivePath(learnerId, id).then(async () => { setProgress(await getLearnerProgress(learnerId)); await loadDashboard(learnerId, id) }).catch(reason => setDashboardError(reason instanceof Error ? reason.message : 'Could not update your active path.')); setScreen('path') }
  useEffect(() => {
    const requestedCourseId = pendingPublicCoursePath.current
    if (!requestedCourseId || !account || loading) return
    if (account.is_admin) {
      pendingPublicCoursePath.current = ''
      try { sessionStorage.removeItem('cloudpath-pending-course-path') } catch { /* Admin routing does not use the learner course request. */ }
      return
    }
    if (!catalog.some(course => course.id === requestedCourseId)) {
      pendingPublicCoursePath.current = ''
      try { sessionStorage.removeItem('cloudpath-pending-course-path') } catch { /* The route still falls back to the certification catalog. */ }
      setScreen('certification-paths')
      setNotice('That in-app course is no longer available. You can still open its official certification page.')
      return
    }
    pendingPublicCoursePath.current = ''
    try { sessionStorage.removeItem('cloudpath-pending-course-path') } catch { /* Course navigation still works for this session. */ }
    choosePath(requestedCourseId)
  }, [account, loading, catalog, learnerId])
  const normalizedSearch = search.trim().toLowerCase()
  const hasStartedCourse = (course: Certification) => Boolean(progress && hasCourseProgress(course, progress))
  const hasMyCourses = catalog.some(course => hasStartedCourse(course) || earnedCertificate(courseCertificates, course.id))
  const filtered = catalog.filter(course => {
    if ((provider !== 'All providers' && course.provider !== provider) || (level !== 'All levels' && course.level !== level)) return false
    const matchingCertificates = courseCertificates.filter(certificate => certificate.pathId === course.id)
    const matchesSearch = !normalizedSearch || `${course.name} ${course.provider} ${course.credentials?.map(credential => `${credential.name} ${credential.code}`).join(' ') ?? ''} ${matchingCertificates.map(certificate => `${certificate.courseName} ${certificate.certificateNumber}`).join(' ')}`.toLowerCase().includes(normalizedSearch)
    return matchesSearch
  }).sort((a, b) => {
    const order = (course: Certification) => course.id === progress?.activePathId ? 0 : hasStartedCourse(course) ? 1 : 2
    return order(a) - order(b) || catalog.indexOf(a) - catalog.indexOf(b)
  })
  const topicState = path && topic && progress ? topicStatus(progress, path.id, topic.id) : 'Not started'
  const topicIndex = path && topic ? path.topics.findIndex(item => item.id === topic.id) : -1
  const previousCompletedTopic = path && progress && topicIndex > 0
    ? path.topics.slice(0, topicIndex).reverse().find(item => topicStatus(progress, path.id, item.id) === 'Mastered')
    : undefined
  const nextTopic = path && topicIndex >= 0 ? path.topics[topicIndex + 1] : undefined
  const nav = (s: Screen) => {
    if (examLocation.current) return
    if (s === 'catalog') {
      if (screen === 'dashboard' && route === '/') {
        document.getElementById('learn-explore-catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      } else {
        exploreCoursesScroll.current = true
        setScreen('dashboard')
        if (route !== '/') navigate('/')
      }
      return
    }
    if (s !== 'mock-test') setCourseExamPathId('')
    setChatOpen(false)
    setScreen(s)
    if (s === 'dashboard') window.scrollTo({ top: 0, behavior: 'smooth' })
    const path = screenPaths[s]
    if (path) navigate(path)
    else if (route !== '/') navigate('/')
  }

  const openLearnerProfile = (key: string, isMe = false) => { if (isMe) { nav('profile'); return }; setChatOpen(false); setScreen('learner-profile'); navigate(`/learners/${encodeURIComponent(key)}`) }
  const continueWithAccount = (user: AccountUser) => { setSignedOutView('auto'); setScreen('dashboard'); try { localStorage.removeItem('cloudpath-pending-logout') } catch { /* The server session still identifies the signed-in account. */ } setAccount(user); setError(''); if (user.is_admin) { navigate('/admin'); setLoading(false) } else { const routedScreen = screenForPath(route); const target = routedScreen || learnerProfileRoute || ['/subscribe', '/test-history'].includes(route) ? route : '/'; navigate(target); if (routedScreen) setScreen(routedScreen); if (learnerProfileRoute) setScreen('learner-profile'); void reload(user) } }
  const refreshDeviceLessons = async () => {
    if (!offlineLearnerId) return
    const rows = await listOfflineLessons(offlineLearnerId)
    setOfflineLessonRows(rows); setOfflineLessonIds(rows.map(row => row.topicId)); setOfflineLessonCount(rows.length)
  }
  const clearAccount = () => {
    setSectionReward(null)
    // Published lesson copies remain on the device. Only authenticated state is cleared.
    setAccount(null); setLearnerId(''); setProgress(null); setCatalog([])
    setCourseCertificates([]); setExternalCertifications([]); setCredentialRecommendations([]); setDashboardData(null)
    setScreen('dashboard'); setChallengeOpenId(''); setChatOpen(false); setChatPrompt(null); setAiUsage(null); setAiUsageError(''); setError('')
    setSignedOutView('auto'); setAuthReady(true); setLoading(false)
  }
  const signOut = async () => { try { localStorage.setItem('cloudpath-pending-logout', 'true') } catch { /* Authentication still clears if browser storage is unavailable. */ } navigate('/'); clearAccount(); try { await api.logout(); localStorage.removeItem('cloudpath-pending-logout') } catch { /* The next launch retries server sign-out before restoring this session. */ } }
  const deleteAccount = async (confirmation: string) => {
    if (account?.sign_in_provider === 'google') await api.deleteGoogleAccount(confirmation)
    else await api.deleteAccount(confirmation)
    await clearOfflineLessons(account!.learner_id).catch(() => {})
    try { localStorage.removeItem('cloudpath-offline-learner') } catch { /* Local device cleanup is best effort after server deletion. */ }
    setOfflineLearnerId(''); setOfflineLessonRows([]); setOfflineLessonIds([]); setOfflineLessonCount(0)
    navigate('/'); clearAccount()
  }

  const premiumActive = aiUsage?.premium_active === true &&
    (!aiUsage.premium_expires_at || Date.parse(aiUsage.premium_expires_at) > Date.now())
  const premiumAccess = aiUsage ? premiumActive : undefined
  if (route === '/admin/invite') return <AdminInvitation/>
  if (!authReady) return <div className="loading"><div className="brand-mark"><Cloud size={22}/></div><span>Restoring your session…</span></div>
  if (!account && offlineLearnerId && (signedOutView === 'offline' || (signedOutView === 'auto' && !online && offlineLessonCount > 0))) return <DeviceLessonLibrary learnerId={offlineLearnerId} onSignIn={() => setSignedOutView('signin')} onRemoved={() => { void refreshDeviceLessons().catch(() => {}) }}/>
  if (route === '/admin') {
    if (!account) return <LoginScreen onContinue={continueWithAccount} offlineLessonCount={offlineLessonCount} onOpenOffline={() => setSignedOutView('offline')}/>
    if (!account.is_admin) { navigate('/'); return <div className="loading">Returning to your learning space…</div> }
    return <AdminArea user={account} onLogout={() => void signOut()} onLearner={() => nav('dashboard')}/>
  }
  if (!account) {
    const publicSection = route === '/' ? 'home' : route === '/leaderboard' ? 'leaderboard' : route === '/certifications' ? 'certifications' : /^\/discussions(?:\/[^/]+)?\/?$/.test(route) || route === '/discuss' ? 'discuss' : 'learn'
    const authMode = new URLSearchParams(window.location.search).get('auth_mode')
    const initialAuth = route === '/register' || authMode === 'signup' ? 'signup' : ['/login', '/subscribe', '/test-history'].includes(route) ? 'signin' : null
    return <PublicLanding section={publicSection} questionId={discussionRoute?.[1] ?? ''} onNavigate={id => { navigate(id ? `/discussions/${encodeURIComponent(id)}` : '/discussions'); window.scrollTo({ top: 0 }) }} onOpenLearn={() => navigate('/learn')} onCoursePath={courseId => { pendingPublicCoursePath.current = courseId; try { sessionStorage.setItem('cloudpath-pending-course-path', courseId) } catch { /* In-memory return navigation remains available. */ } }} initialAuth={initialAuth} onCloseAuth={() => { pendingPublicCoursePath.current = ''; try { sessionStorage.removeItem('cloudpath-pending-course-path') } catch { /* The in-memory request is also cleared. */ } if (route === '/login' || route === '/register') navigate('/') }} onContinue={continueWithAccount} CertificationPathsView={CertificationPaths}/>
  }
  if (route === '/subscribe') return <PremiumSubscription onBack={() => { navigate('/'); setScreen('dashboard') }} returnToReview={premiumReturnLink()} onSubscriptionChanged={refreshSubscriptionAccess}/>
  if (route === '/test-history') return <PremiumAssessmentHistory premiumAccess={premiumAccess} reviewTokensRemaining={aiUsage?.review_tokens_remaining} onBack={() => nav('mock-test')} onUsageChanged={() => { void refreshAiUsage(account.learner_id) }}/>
  if (loading || (!progress && !error)) return <div className="loading"><div className="brand-mark"><Cloud size={22}/></div><span>Opening your learning space…</span><div className="loading-bar"/></div>
  if (error) return <div className="error-page"><Cloud size={36}/><h1>Something went wrong</h1><p>{error}</p><button className="button primary" onClick={() => void reload()}>Try again</button></div>
  const avatarAiEnabled = premiumActive && online && aiUsage?.avatar_ai_enabled === true
  const avatarAiMessage = premiumAccess === undefined ? 'Checking cartoon generation access…'
    : !premiumAccess ? 'AI cartoon generation is included with Premium.'
    : aiUsage?.avatar_generations_remaining === 0 ? 'Your daily cartoon generation allowance is used.'
    : 'Cartoon generation is temporarily unavailable.'
  const readingUpgrade = !premiumActive && aiUsage?.block_reason === 'AI_TOKEN_LIMIT_REACHED'
  const aiEnabled = aiUsage?.ai_enabled === true && !aiUsageError && online
  const aiBlockMessage = !online ? 'Study help requires an internet connection.' : aiUsageError || (aiUsage ? aiUnavailableMessage(aiUsage) : 'Checking study help…')
  const finishingCourse = screen === 'quiz' && result?.passed && path && (earnedCertificate(courseCertificates, path.id) || progress && isCourseComplete(path))
  const isReadingScreen = screen === 'lesson' || screen === 'quiz' && !finishingCourse
  return <AdventureProvider key={account.id} online={online} streak={dashboardData?.weekly_streak?.current_streak_days ?? 0}>
    <CartoonProvider learnerId={account.learner_id} premiumActive={premiumAccess} generationsRemaining={aiUsage?.avatar_generations_remaining} aiEnabled={avatarAiEnabled} aiBlockMessage={avatarAiMessage} onAiUsageChanged={() => { void refreshAiUsage(account.learner_id) }}>
    <AdventureShell screen={screen} examFocused={examFocused} premiumAccess={premiumAccess} weeklyStreak={dashboardData?.weekly_streak ?? null} streakError={dashboardError} onRefreshStreak={() => loadDashboard(account.learner_id, pathId)} reading={isReadingScreen || screen === 'offline' && !!offlineReadingTopic} name={displayName} catalog={catalog} pathId={pathId} onNavigate={nav} onLogout={() => void signOut()} online={online}
      notifications={<ChallengeNotifications key={account.learner_id} learnerId={account.learner_id} online={online} onProfile={openLearnerProfile} onOpen={(id, activeDuel) => { nav(activeDuel ? 'active-users' : 'challenges'); setChallengeOpenId(id) }}/> }>
        {screen === 'dashboard' && path && progress && <>{hasMyCourses && <AdventureDashboard path={path} catalog={catalog} onPath={choosePath} progress={progress} certificates={courseCertificates} error={dashboardError} onNavigate={nav} recommendations={credentialRecommendations}/>}<section id="learn-explore-catalog" className={`catalog-screen learn-explore-catalog${!hasMyCourses ? ' is-first-section' : credentialRecommendations.length ? ' has-recommendations' : ''}`}><Catalog certificates={courseCertificates} items={filtered} providers={[...new Set(catalog.map(item => item.provider))].sort()} provider={provider} level={level} search={search} setProvider={setProvider} setLevel={setLevel} setSearch={setSearch} onPath={choosePath} progress={progress} refreshing={catalogRefreshing} error={catalogError} onRefresh={() => void refreshCatalog()}/></section></>}
        {screen === 'dashboard' && !path && <section id="learn-explore-catalog" className="catalog-screen empty-learning-home"><PageIntro compact eyebrow="YOUR LEARNING SPACE" title={catalogRefreshing ? 'Loading courses…' : catalogError ? 'Could not load courses' : 'No courses available right now'} description={catalogError || (catalogRefreshing ? undefined : 'New courses will appear here when they are published.')} icon={BookOpen}><button type="button" className="button subtle-button catalog-refresh-button" onClick={() => void refreshCatalog()} disabled={catalogRefreshing}><RefreshCw size={14}/>{catalogRefreshing ? 'Refreshing…' : 'Refresh courses'}</button></PageIntro><div className="empty-state"><BookOpen size={28}/><h3>{catalogRefreshing ? 'Checking for courses…' : catalogError ? 'Try refreshing the course list' : 'Your course list is empty'}</h3><div className="empty-learning-actions"><button className="button primary" onClick={() => nav('certification-paths')}>Browse certification paths <ArrowRight size={15}/></button><button className="button subtle-button" onClick={() => nav('discussions')}>Answer community questions <ArrowRight size={15}/></button><button className="text-link" onClick={() => nav('profile')}>View your profile</button></div></div></section>}
        {screen === 'certification-paths' && <CertificationPaths certifications={externalCertifications} courses={catalog} onCoursePath={choosePath}/>}
        {screen === 'path' && path && progress && <PathView path={path} progress={progress} courseComplete={isCourseComplete(path)} hasCertificate={!!earnedCertificate(courseCertificates, path.id)} onViewCertificate={() => nav('profile')} onTopic={openTopic} onBack={() => nav(pathReturnScreen)} />}{screen === 'path' && path && progress && isCourseComplete(path) && !earnedCertificate(courseCertificates, path.id) && <CourseCompletionScreen key={path.id} learnerId={learnerId} path={path} onIssued={certificate => setCourseCertificates(current => [certificate, ...current.filter(item => item.pathId !== certificate.pathId)])} onView={() => nav('profile')} onRead={() => nav('path')}/>}
        {screen === 'lesson' && path && topic && progress && <Lesson path={path} topic={topic} online={online} status={topicState} offlineSaved={offlineLessonIds.includes(topic.id)} offlineSaving={offlineSavingId === topic.id} offlineUpdatedAt={offlineLessonRows.find(row => row.topicId === topic.id)?.updatedAt ?? null} offlineError={offlineSaveError} onSaveOffline={async () => { setOfflineSavingId(topic.id); setOfflineSaveError(''); try { const savedLesson = await saveOfflineLesson(learnerId, path, topic); setOfflineLessonRows(rows => [savedLesson, ...rows.filter(row => row.topicId !== topic.id)]); setOfflineLessonIds(ids => ids.includes(topic.id) ? ids : [...ids, topic.id]); setOfflineLessonCount(count => offlineLessonIds.includes(topic.id) ? count : count + 1); setNotice('Lesson saved on this device for offline access') } catch (reason) { setOfflineSaveError(reason instanceof Error ? reason.message : 'Could not save this lesson offline.') } finally { setOfflineSavingId('') } }} aiEnabled={aiEnabled} aiBlockMessage={aiBlockMessage} readingUpgrade={readingUpgrade} readingTokensRemaining={aiUsage?.included_tokens_remaining} setSimpleOpen={setSimpleOpen} chatOpen={chatOpen} chatWidth={chatWidth} setChatWidth={setChatWidth} onAiUsageChanged={() => { void refreshAiUsage(learnerId) }} onExplainSimply={() => { if (!aiEnabled) return; setChatPrompt(current => ({ id: (current?.id ?? 0) + 1, topicId: topic.id, prompt: `Please explain “${topic.title}” in simple English. Use short sentences, avoid jargon, and include one everyday analogy and example. Keep the explanation encouraging and easy for a beginner to understand.` })); setChatOpen(true) }} onRealWorldExample={() => { if (!aiEnabled) return; setChatPrompt(current => ({ id: (current?.id ?? 0) + 1, topicId: topic.id, prompt: `Explain “${topic.title}” with one clear real-world example. Start with a short plain-English definition, then describe a familiar situation and connect each part of it to the cloud concept. Avoid jargon and keep it beginner-friendly.` })); setChatOpen(true) }} initialPrompt={chatPrompt?.topicId === topic.id ? chatPrompt : null} onChatClose={() => setChatOpen(false)} onBack={() => nav('path')} onQuiz={startQuiz} previousTopic={previousCompletedTopic ? { title: previousCompletedTopic.title, onReview: () => openTopic(previousCompletedTopic.id) } : undefined} onNext={nextTopic ? () => openTopic(nextTopic.id) : undefined} />}
        {screen === 'quiz' && path && topic && (quizError ? <div className="empty-state" role="alert"><ListChecks size={26}/><h3>{answers.length === topic.questions.length ? "Quiz submission failed" : "Quiz unavailable"}</h3><p>{quizError}</p>{answers.length === topic.questions.length && <button className="button primary" disabled={quizSubmitting} onClick={submitAnswer}>Retry submitting answers</button>}<button className="button subtle-button" onClick={() => nav('lesson')}>Return to lesson</button></div> : topic.questions.length ? <AdventureQuiz topic={topic} premiumActive={premiumAccess} onAiUsageChanged={() => { void refreshAiUsage(account.learner_id) }} passMark={quizPassPercent} qIndex={qIndex} selected={selected} setSelected={setSelected} result={result} review={answers} busy={quizSubmitting} onBack={() => nav('lesson')} onSubmit={submitAnswer} onRetry={startQuiz} onNext={() => { const i = path.topics.findIndex(t => t.id === topic.id); const next = path.topics[i + 1]; if (!next) { setScreen('path'); return } openTopic(next.id) }} /> : <div className="loading"><span>Loading published quiz…</span><div className="loading-bar"/></div>)}
        {screen === 'learner-profile' && learnerProfileRoute && <LearnerProfileScreen key={learnerProfileRoute[1]} profileKey={learnerProfileRoute[1]} online={online} onOpen={openLearnerProfile} onOwn={() => nav('profile')} onBack={() => nav('leaderboard')}/>}
        {screen === 'profile' && <Profile aiUsage={aiUsage} identity={<OwnFollowSummary compact premiumAccess={premiumAccess} key={account.learner_id} online={online} onOpen={openLearnerProfile} name={displayName} email={account.email} onNameChanged={name => setAccount(current => current ? { ...current, display_name: name } : current)} onSettings={() => nav('settings')}/>} offlineLessonCount={offlineLessonCount} onOffline={() => nav('offline')} online={online} catalog={catalog} progress={progress ?? EMPTY_LEARNER_PROGRESS} certificates={courseCertificates} externalCertifications={externalCertifications} learnerId={account.learner_id} overall={overall} onCertificationsChanged={async () => setExternalCertifications(recordList(await api.certifications(account.learner_id)))} onPath={choosePath} onExplore={() => nav('catalog')}/>}
        {screen === 'mock-test' && progress && <PracticeTestSection onExamFocus={handleExamFocus} catalog={catalog} learnerId={account.learner_id} online={online} premiumActive={premiumAccess} onAiUsageChanged={() => { void refreshAiUsage(account.learner_id) }} finalExamPath={catalog.find(item => item.id === courseExamPathId) ?? null} onCertificateIssued={issueCertificate} onViewCertificates={() => nav('profile')} onBackToCourse={pathId => { if (pathId) setPathId(pathId); setCourseExamPathId(''); setScreen('path') }} />}
        {screen === 'offline' && <OfflineLessons learnerId={learnerId} onReadingChange={setOfflineReadingTopic} onRemoved={() => { void refreshDeviceLessons().catch(() => {}) }}/>}
        {screen === 'settings' && <Settings email={account.email} usesGoogle={account.sign_in_provider === 'google'} onDeleteAccount={deleteAccount}/>}
        {screen === 'leaderboard' && <CoinLeaderboard online={online} onProfile={openLearnerProfile} onChallenge={(courseId, person) => { setChallengePrefill({ courseId, person }); nav('challenges') }}/>}
        {screen === 'discussions' && <Discussions key={account.learner_id} online={online} questionId={discussionRoute?.[1] ?? ''} onNavigate={id => navigate(id ? `/discussions/${encodeURIComponent(id)}` : '/discussions')}/>}
        {(screen === 'challenges' || screen === 'active-users') && <ChallengesSection screen={screen} onNavigate={nav}>
          {screen === 'challenges' && <QuizChallenges prefill={challengePrefill} onPrefillHandled={() => setChallengePrefill(null)} learnerId={account.learner_id} online={online} openChallengeId={challengeOpenId} onOpenHandled={() => setChallengeOpenId('')} premiumAccess={premiumAccess} aiEnabled={premiumActive && aiUsage?.review_ai_enabled === true}
            aiBlockMessage={aiUsage?.review_tokens_remaining === 0 ? 'Your daily AI explanation allowance is used.' : 'AI explanations are temporarily unavailable.'} onAiUsageChanged={() => { void refreshAiUsage(account.learner_id) }} onStudyCourse={courseId => courseId ? choosePath(courseId) : nav('catalog')}/>}
          {screen === 'active-users' && <ActiveUsers learnerId={account.learner_id} online={online} openChallengeId={challengeOpenId} onOpenHandled={() => setChallengeOpenId('')} onStudyCourse={choosePath}/>}
        </ChallengesSection>}

    {!examFocused && <LevelRewardCelebration learnerId={account.learner_id} online={online}/>}
    {!examFocused && sectionReward && <SectionRewardCelebration reward={sectionReward} onReview={() => { setSectionReward(null); setScreen('quiz') }} onContinue={() => {
      const reward = sectionReward
      setSectionReward(null)
      coinsChanged()
      if (reward.courseComplete) { setScreen('quiz'); return }
      setPathId(reward.pathId)
      const rewardCourse = catalog.find(course => course.id === reward.pathId)
      if (reward.nextTopicId && (!progress || !rewardCourse || !topicIsUnlocked(rewardCourse, reward.nextTopicId, progress))) { setScreen('path'); setNotice('Pass the previous topic quiz to unlock this stop.'); return }
      if (reward.nextTopicId) { setTopicId(reward.nextTopicId); setResult(null); setScreen('lesson'); saveLessonPosition(reward.pathId, reward.nextTopicId) }
      else setScreen('path')
    }}/>}
    {notice && <div className="toast" role="status"><CheckCircle2 size={17}/>{notice}</div>}
    </AdventureShell>{!examFocused && <CartoonStudio/>}</CartoonProvider>
  </AdventureProvider>
}

function ProgressBar({ value, label }: { value: number; label: string }) { return <div className="progress-wrap"><div className="progress-track" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${value}%` }}/></div><span className="progress-value">{value}%</span></div> }
function ProviderLogo({ provider }: { provider: Provider }) {
  if (provider === 'AWS') return <svg className="provider-logo aws-logo" viewBox="0 0 40 28" role="img" aria-label="AWS logo"><text x="3" y="17" fontSize="15" fontWeight="700" fill="currentColor" fontFamily="Arial, sans-serif">aws</text><path d="M7 22c8 5 19 5 27-1" fill="none" stroke="#f39a24" strokeWidth="2" strokeLinecap="round"/><path d="m30 18 4 2-3 3" fill="none" stroke="#f39a24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
  if (provider === 'Microsoft Azure') return <svg className="provider-logo azure-logo" viewBox="0 0 28 28" role="img" aria-label="Microsoft Azure logo"><path d="M13 3h8l-9 22H4z" fill="#0078d4"/><path d="M15 17h10l-2.5 6H12z" fill="#50e6ff"/></svg>
  if (provider !== 'Google Cloud') return <span className="provider-generic-mark" aria-label={`${provider} provider`}>{provider.trim().slice(0, 2).toUpperCase()}</span>
  return <svg className="provider-logo gcp-logo" viewBox="0 0 32 28" role="img" aria-label="Google Cloud logo"><path d="M10 21H7a6 6 0 0 1-.6-12A9 9 0 0 1 23 7" fill="none" stroke="#34a853" strokeWidth="4" strokeLinecap="round"/><path d="M23 7a8 8 0 0 1 2 13" fill="none" stroke="#4285f4" strokeWidth="4" strokeLinecap="round"/><path d="M25 20H14" fill="none" stroke="#fbbc04" strokeWidth="4" strokeLinecap="round"/><path d="M10 21h4" fill="none" stroke="#ea4335" strokeWidth="4" strokeLinecap="round"/></svg>
}
function CredentialLogo({ journey, exam, name }: { journey: CertificationJourney; exam: string; name: string }) {
  const subject = `${journey.role} ${journey.title} ${exam} ${name}`.toLowerCase()
  if (/\b(ai|artificial intelligence|machine learning|ml)\b/.test(subject)) return <span className="credential-mark credential-ai" aria-label="AI certification"><BrainCircuit size={17}/></span>
  if (/\b(data|database|analytics|fabric|databricks)\b/.test(subject)) return <span className="credential-mark credential-data" aria-label="Data certification"><Database size={17}/></span>
  return <span className={`credential-mark credential-${journey.provider === 'AWS' ? 'aws' : journey.provider === 'Microsoft Azure' ? 'azure' : journey.provider === 'Google Cloud' ? 'gcp' : 'other'}`}><ProviderLogo provider={journey.provider}/></span>
}

export function Catalog({ certificates, items, providers, provider, level, search, setProvider, setLevel, setSearch, onPath, progress, refreshing, error, onRefresh }: { certificates: CourseCertificate[]; items: Certification[]; providers: string[]; provider: string; level: string; search: string; setProvider: (s: string) => void; setLevel: (s: string) => void; setSearch: (s: string) => void; onPath: (id: string) => void; progress: LearnerProgress | null; refreshing: boolean; error: string; onRefresh: () => void }) {
  const durationMinutes = (duration: string) => {
    const matcher = /(\d+(?:\.\d+)?)\s*(minutes?|mins?|m|hours?|hrs?|h)\b/g
    let total = 0
    let match: RegExpExecArray | null
    while ((match = matcher.exec(duration.toLowerCase()))) {
      total += Number(match[1]) * (/^(h|hr|hrs|hour|hours)$/.test(match[2]) ? 60 : 1)
    }
    return total > 0 ? total : null
  }
  const formatDuration = (minutes: number) => {
    const rounded = Math.max(1, Math.round(minutes))
    const hours = Math.floor(rounded / 60)
    const remainder = rounded % 60
    return hours ? `${hours} hr${remainder ? ` ${remainder} min` : ''}` : `${rounded} min`
  }
  return <>
    <PageIntro compact eyebrow="DISCOVER SOMETHING NEW" title="Explore All Courses" description="Choose a certification path and build your skills one lesson at a time." icon={BookOpen}>
      <button type="button" className="button subtle-button catalog-refresh-button" disabled={refreshing} onClick={onRefresh}><RefreshCw size={14}/>{refreshing ? 'Refreshing…' : 'Refresh paths'}</button>
    </PageIntro>
    {error && <div className="catalog-load-error" role="alert">Could not refresh the path catalog: {error}</div>}
    <section className="catalog-tools">
      <label className="search-field"><Search size={17}/><input aria-label="Search certifications" placeholder="Search paths…" value={search} onChange={e => setSearch(e.target.value)}/></label>
      <label className="select-field"><span className="sr-only">Filter by provider</span><select aria-label="Filter by provider" value={provider} onChange={e => setProvider(e.target.value)}><option>All providers</option>{providers.map(p => <option key={p}>{p}</option>)}</select></label>
      <label className="select-field"><span className="sr-only">Filter by level</span><select aria-label="Filter by level" value={level} onChange={e => setLevel(e.target.value)}><option>All levels</option>{[...new Set(items.map(item => item.level))].map(option => <option key={option}>{option}</option>)}</select></label>
    </section>
    {refreshing && !items.length ? <div className="loading"><span>Loading learning paths…</span></div> : items.length ? (
      <section className="catalog-grid">
        {items.map(course => {
          const done = progress ? course.topics.filter(topic => topicStatus(progress, course.id, topic.id) === 'Mastered').length : 0
          const completed = !!earnedCertificate(certificates, course.id)
          const pct = completed ? 100 : course.topics.length ? Math.round(done / course.topics.length * 100) : 0
          const remainingTopics = course.topics.filter(topic => !progress || topicStatus(progress, course.id, topic.id) !== 'Mastered')
          const started = !!progress && course.topics.some(topic => topicStatus(progress, course.id, topic.id) !== 'Not started')
          const topicDurations = course.topics.map(topic => durationMinutes(topic.duration))
          const totalMinutes = topicDurations.every(value => value !== null)
            ? topicDurations.reduce<number>((sum, value) => sum + (value ?? 0), 0)
            : course.hours > 0 ? course.hours * 60 : null
          const remainingMinutes = completed || !remainingTopics.length || totalMinutes === null
            ? null
            : topicDurations.every(value => value !== null)
              ? course.topics.reduce((sum, topic, index) => sum + (progress && topicStatus(progress, course.id, topic.id) === 'Mastered' ? 0 : topicDurations[index] ?? 0), 0)
              : started
                ? totalMinutes * remainingTopics.length / Math.max(1, course.topics.length)
                : totalMinutes
          return <article className="catalog-card" key={course.id}>
            <div className="catalog-card-head">
              <span className={`provider-mark large catalog-course-logo${course.imageUrl ? ' has-image' : ''}`}>
                {course.imageUrl ? <img src={course.imageUrl} alt={course.imageAlt || `${course.name} logo`} loading="lazy" onError={event => { event.currentTarget.hidden = true }}/> : <ProviderLogo provider={course.provider}/>}
              </span>
              <span className="level-pill">{course.level}</span>
            </div>
            <h2>{course.name}</h2>
            {completed && <span className="course-completed-badge"><CheckCircle2 size={14}/>Completed</span>}
            <p>{course.description.replace(/ by studying the included topics\.?$/i, '.')}</p>
            <div className="catalog-card-footer">
              {remainingMinutes !== null && <div className="catalog-study-time"><Clock3 size={14}/><span>{started ? `Estimated time remaining · ${formatDuration(remainingMinutes)}` : `Estimated course time · ${formatDuration(remainingMinutes)}`}</span></div>}
              {started && <>
                <div className="catalog-progress-label"><span>Course progress</span><b>{done} of {course.topics.length} topics <i>·</i> {pct}%</b></div>
                <div className="catalog-progress"><ProgressBar value={pct} label={`${course.name} progress`}/></div>
              </>}
              <button className="button card-button" onClick={() => onPath(course.id)}>{completed ? 'Review course' : done ? 'Continue learning' : 'Start learning'} <ArrowRight size={15}/></button>
            </div>
          </article>
        })}
      </section>
    ) : <div className="empty-state"><Search size={24}/><h3>No paths found</h3><p>No matching learning paths were found.</p><button className="button subtle-button" onClick={() => { setSearch(''); setProvider('All providers'); setLevel('All levels') }}>Clear filters</button></div>}
  </>
}

const roadMapPath = (points: { x: number; y: number }[]) => points.map((point, index) => {
  const x = point.x * 10, y = point.y * 3.6
  if (index === 0) return `M ${x} ${y}`
  const previous = points[index - 1]
  const middleX = (previous.x + point.x) * 5
  return `C ${middleX} ${previous.y * 3.6}, ${middleX} ${y}, ${x} ${y}`
}).join(' ')
const roadMapPoints = (count: number) => count <= 2 ? [{ x: 14, y: 65 }, { x: 86, y: 35 }] : count === 3 ? [{ x: 13, y: 66 }, { x: 50, y: 31 }, { x: 87, y: 66 }] : count === 4 ? [{ x: 12, y: 65 }, { x: 37, y: 31 }, { x: 63, y: 66 }, { x: 88, y: 32 }] : Array.from({ length: count }, (_, index) => ({ x: 10 + (index / Math.max(1, count - 1)) * 80, y: index % 2 ? 31 : 66 }))

type RoadmapArea = string
const journeyArea = (journey: CertificationJourney): RoadmapArea => journey.area || ''

type RecordedCredential = Record<string, any>
const normalizeCredential = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '')
const credentialMatchesStep = (credential: RecordedCredential, step: CertificationJourney['steps'][number]) => {
  if (credential.credential_id && step.credential_id && String(credential.credential_id) === String(step.credential_id)) return true
  const recordedCode = normalizeCredential(credential.exam_code ?? '')
  const stepCode = normalizeCredential(step.exam)
  if (recordedCode && stepCode && recordedCode === stepCode) return true
  const recordedName = normalizeCredential(credential.credential_name ?? '')
  const stepName = normalizeCredential(step.name)
  return !!recordedName && !!stepName && (recordedName === stepName || recordedName.includes(stepName) || stepName.includes(recordedName))
}

function CertificationPaths({ certifications, courses, onCoursePath, courseActionLabel = 'Start in-app course' }: { certifications: RecordedCredential[]; courses: Pick<Certification, 'id' | 'provider' | 'name' | 'credentials'>[]; onCoursePath: (pathId: string) => void; courseActionLabel?: string }) {
  const [selectedProvider, setSelectedProvider] = useState<Provider>('')
  const [view, setView] = useState<'paths' | 'credentials'>('paths')
  const [selectedArea, setSelectedArea] = useState<RoadmapArea>('')
  const [selectedJourneyId, setSelectedJourneyId] = useState('')
  const [journeySearch, setJourneySearch] = useState('')
  const [activeStepIndex, setActiveStepIndex] = useState(0)
  const [apiJourneys, setApiJourneys] = useState<CertificationJourney[]>([])
  const [journeyError, setJourneyError] = useState('')
  const [journeysLoading, setJourneysLoading] = useState(true)
  useEffect(() => {
    let active = true
    // Fetch saved journeys without restricting the provider so newly onboarded
    // certification organizations appear automatically.
    void Promise.all([api.providers(), api.journeys({ limit: 100, offset: 0 })]).then(([providerRows, rows]) => {
      if (!active) return
      const names = new globalThis.Map<string, string>(recordList(providerRows).map((provider: any) => [provider.id, provider.name]))
      const mapped = recordList(rows).map((journey: any) => ({
        id: journey.id,
        provider: names.get(journey.provider_id) ?? journey.provider ?? journey.provider_id ?? 'Unknown provider',
        area: journey.area ?? journey.credential_area ?? '',
        role: journey.role,
        title: journey.title,
        summary: journey.summary ?? '',
        steps: (journey.steps ?? []).map((step: any) => ({ ...step, credential_id: step.credential_id ?? null, name: step.credential_name ?? step.name ?? step.exam ?? 'Certification', exam: credentialCode(step), note: step.note ?? '', url: step.url ?? '' })),
      })).filter((journey: CertificationJourney) => journey.steps.length > 0)
      setApiJourneys(mapped)
      setJourneyError('')
      if (mapped.length) {
        const first = mapped[0]
        setSelectedJourneyId(first.id)
        setSelectedProvider(first.provider)
        setSelectedArea(journeyArea(first))
      }
    }).catch(error => { if (active) setJourneyError(error instanceof Error ? error.message : 'Could not load certification journeys.') }).finally(() => { if (active) setJourneysLoading(false) })
    return () => { active = false }
  }, [])
  const recordedCredentials = certifications
  const providers = [...new Set(apiJourneys.map(journey => journey.provider))].sort((a, b) => a.localeCompare(b))
  const providerJourneysAll = apiJourneys.filter(journey => journey.provider === selectedProvider)
  const roadmapAreas = [...new Set(providerJourneysAll.map(journeyArea).filter(Boolean))]
  const normalizedJourneySearch = journeySearch.trim().toLowerCase()
  const providerJourneys = providerJourneysAll.filter(journey => !normalizedJourneySearch || `${journey.role} ${journey.title} ${journey.summary} ${journey.area ?? ''} ${journey.steps.map(step => `${step.name} ${step.exam}`).join(' ')}`.toLowerCase().includes(normalizedJourneySearch))
  const journeys = providerJourneys.filter(journey => normalizedJourneySearch || !selectedArea || journeyArea(journey) === selectedArea)
  const selectedJourney = journeys.find(journey => journey.id === selectedJourneyId) ?? journeys[0]
  const completed = selectedJourney ? selectedJourney.steps.flatMap((step, index) => recordedCredentials.some(credential => credentialMatchesStep(credential, step)) ? [index] : []) : []
  const requiredSteps = selectedJourney?.steps.filter(step => !step.optional) ?? []
  const requiredCompletedCount = requiredSteps.filter(step => recordedCredentials.some(credential => credentialMatchesStep(credential, step))).length
  const progressTotal = requiredSteps.length || selectedJourney?.steps.length || 0
  const nextStep = selectedJourney?.steps.findIndex((step, index) => !step.optional && !completed.includes(index)) ?? -1
  const optionalFoundationIndex = selectedJourney?.steps.findIndex((step, index) => step.optional && !completed.includes(index)) ?? -1
  useEffect(() => {
    if (!selectedJourney) return
    const firstStep = requiredCompletedCount < requiredSteps.length && optionalFoundationIndex >= 0
      ? optionalFoundationIndex
      : nextStep < 0 ? Math.max(0, selectedJourney.steps.length - 1) : nextStep
    setActiveStepIndex(firstStep)
  }, [selectedJourney?.id, nextStep, optionalFoundationIndex, requiredCompletedCount, requiredSteps.length])
  const mapPoints = selectedJourney ? roadMapPoints(selectedJourney.steps.length) : []
  const mapPath = roadMapPath(mapPoints)
  const supportsDirectory = true

  const changeProvider = (name: Provider) => {
    const next = apiJourneys.find(journey => journey.provider === name)
    setSelectedProvider(name)
    setJourneySearch('')
    if (next) { setSelectedJourneyId(next.id); setSelectedArea(journeyArea(next)); setActiveStepIndex(0) } else { setSelectedJourneyId(''); setSelectedArea('') }
    setView('paths')
  }
  const changeArea = (area: RoadmapArea) => {
    setJourneySearch('')
    setSelectedArea(area)
    const next = providerJourneysAll.find(journey => journeyArea(journey) === area)
    if (next) { setSelectedJourneyId(next.id); setActiveStepIndex(0) }
  }
  return <div className="certification-paths-page">
    <PageIntro compact eyebrow="YOUR GOAL, MADE INTO A PLAN" title="Certification paths" description={<>Start with the right foundation, choose the role you want, and track each certification along the way.<span className="path-note"><ShieldCheck size={16}/><span>Prerequisites and optional foundations follow the saved roadmap data. Check official provider details before booking.</span></span></>} icon={Map}/>
    {journeyError && <div className="empty-state" role="alert"><p>{journeyError}</p></div>}
    {journeysLoading ? <div className="cert-path-loading" role="status"><span className="cert-path-spinner"/><span>Loading certification paths…</span></div> : <>
    <div className="provider-switch" role="group" aria-label="Choose certification provider">{providers.map(name => <button key={name} className={selectedProvider === name ? 'selected' : ''} aria-pressed={selectedProvider === name} onClick={() => changeProvider(name)}><span className={`provider-mark ${selectedProvider === name ? 'active' : ''}`}><ProviderLogo provider={name}/></span><span>{name}</span>{selectedProvider === name && <CheckCircle2 size={16}/>}</button>)}</div>
    {supportsDirectory && <div className="credential-view-switch" role="tablist" aria-label={`${selectedProvider} certification view`}><button role="tab" aria-selected={view === 'paths'} className={view === 'paths' ? 'active' : ''} onClick={() => setView('paths')}><Map size={16}/>Interactive roadmaps</button><button role="tab" aria-selected={view === 'credentials'} className={view === 'credentials' ? 'active' : ''} onClick={() => setView('credentials')}><GraduationCap size={16}/>Browse {selectedProvider} credentials</button></div>}
    {view === 'credentials' ? <CredentialDirectory provider={selectedProvider} courses={courses} onCoursePath={onCoursePath} courseActionLabel={courseActionLabel}/> : <>
      {!providerJourneys.length ? <div className="cert-path-empty"><Map size={26}/><h3>{normalizedJourneySearch ? 'No matching journeys' : `No ${selectedProvider} roadmaps yet`}</h3><p>{normalizedJourneySearch ? 'Try another role, exam code, or certification name.' : 'New roadmaps published by the admin team will appear here.'}</p></div> : <>{!normalizedJourneySearch && roadmapAreas.length > 0 && <div className="roadmap-area-picker" role="tablist" aria-label="Choose a learning area">{roadmapAreas.map(area => { const count = providerJourneysAll.filter(journey => journeyArea(journey) === area).length; return <button key={area} role="tab" aria-selected={selectedArea === area} className={selectedArea === area ? 'active' : ''} onClick={() => changeArea(area)}><span className="roadmap-area-step">{area === 'Cloud & infrastructure' ? <Cloud size={18}/> : area === 'AI & machine learning' ? <BrainCircuit size={18}/> : <Database size={18}/>}</span><span><b>{area}</b><small>{count} {count === 1 ? 'roadmap' : 'roadmaps'}</small></span><ChevronRight size={16}/></button>})}</div>}
      <div className="roadmap-role-heading"><div><div className="eyebrow spaced">CHOOSE YOUR DESTINATION</div><h2>Choose a certification journey</h2></div><label className="search-field"><Search size={16}/><input aria-label="Search certification journeys" placeholder="Search journeys or roles…" value={journeySearch} onChange={event => setJourneySearch(event.target.value)}/></label><span>{journeys.length} {journeys.length === 1 ? 'roadmap' : 'roadmaps'}</span></div>
      <div className="roadmap-goal-picker" role="group" aria-label="Choose your certification goal">{journeys.map(journey => <button key={journey.id} className={selectedJourney?.id === journey.id ? 'active' : ''} aria-pressed={selectedJourney?.id === journey.id} onClick={() => { setSelectedJourneyId(journey.id); setActiveStepIndex(0) }}><span className="goal-picker-icon"><CredentialLogo journey={journey} exam={journey.steps[0].exam} name={journey.steps[0].name}/></span><span className="goal-picker-text"><b>{journey.role}</b><small>{journey.steps[0].exam ? `${journey.steps[0].exam} start` : 'Start here'}</small></span><span className="goal-picker-check">{selectedJourney?.id === journey.id ? <Check size={14}/> : <ChevronRight size={14}/>}</span></button>)}</div>

      {selectedJourney && <>

        <section className="roadmap-detail" key={selectedJourney.id}><div className="roadmap-detail-heading"><div><div className="eyebrow spaced">YOUR ROAD AHEAD</div><h2>{selectedJourney.title}</h2><p>{selectedJourney.summary}</p></div><div className="roadmap-completion"><b>{requiredCompletedCount}/{progressTotal}</b><span>required steps complete</span><div className="roadmap-completion-track"><span style={{ width: `${progressTotal ? Math.round((requiredCompletedCount / progressTotal) * 100) : 0}%` }}/></div></div></div>
          <div className={`roadmap-map-scene${selectedJourney.steps.length > 4 ? ' many-stops' : ''}`}><span className="map-cloud map-cloud-one"/><span className="map-cloud map-cloud-two"/><span className="map-hill map-hill-one"/><span className="map-hill map-hill-two"/><span className="map-start-flag">START</span><span className="map-goal-flag">GOAL</span>
            <svg className="roadmap-map-svg" viewBox="0 0 1000 360" preserveAspectRatio="none" aria-hidden="true"><path className="map-road-shadow" d={mapPath}/><path className="map-road-edge" d={mapPath}/><path className="map-road-bed" d={mapPath}/><path className="map-road-progress" d={mapPath} pathLength="100" strokeDasharray="100" strokeDashoffset={100 - Math.round((requiredCompletedCount / Math.max(1, progressTotal)) * 100)}/><path className="map-road-dashes" d={mapPath}/></svg>
            {selectedJourney.steps.map((step, index) => { const point = mapPoints[index]; const isDone = completed.includes(index); const isCurrent = index === nextStep; return <button key={`${selectedJourney.id}-${step.exam}`} className={`roadmap-map-stop ${isDone ? 'done' : ''} ${isCurrent ? 'current' : ''} ${step.optional ? 'optional' : ''} ${activeStepIndex === index ? 'focused' : ''}`} style={{ left: `${point.x}%`, top: `${point.y}%`, '--stop-delay': `${180 + index * 110}ms` } as React.CSSProperties} aria-pressed={activeStepIndex === index} aria-label={`Milestone ${index + 1}: ${step.name}, ${step.exam}${step.optional ? ', optional foundation, can be skipped' : ''}${isDone ? ', complete' : ''}`} onClick={() => setActiveStepIndex(index)}><span className="map-stop-pin">{isDone ? <Check size={16}/> : String(index + 1).padStart(2, '0')}</span><span className="map-stop-copy"><i className={step.optional ? 'map-step-optional-tag' : ''}>{step.optional ? 'OPTIONAL · CAN SKIP' : isDone ? 'COMPLETE' : isCurrent ? 'YOUR NEXT STEP' : `MILESTONE ${index + 1}`}</i><b>{step.exam}</b><small>{step.name}</small></span></button>})}
          </div>
          {selectedJourney.steps[activeStepIndex] && (() => {
            const step = selectedJourney.steps[activeStepIndex]
            const credential = recordedCredentials.find(item => credentialMatchesStep(item, step))
            const isDone = !!credential
            const isCurrent = !isDone && activeStepIndex === nextStep
            const stepIdentity = [step.exam, step.name].map(normalizeCredential).filter(Boolean)
            const matchingCourse = courses.find(course => {
              if (normalizeCredential(course.provider) !== normalizeCredential(selectedJourney.provider)) return false
              const courseIdentity = [course.name, ...(course.credentials ?? []).flatMap(item => [item.code, item.name])].map(value => normalizeCredential(value ?? '')).filter(Boolean)
              return courseIdentity.some(identity => stepIdentity.includes(identity))
            })
            return <article key={`${selectedJourney.id}-${step.exam}`} className="roadmap-step-detail">
              <div className="roadmap-step-detail-icon"><CredentialLogo journey={selectedJourney} exam={step.exam} name={step.name}/></div>
              <div className="roadmap-step-detail-copy">
                <div className="roadmap-step-detail-eyebrow">
                  {step.optional ? <><span className="roadmap-step-optional-label">OPTIONAL FOUNDATION · YOU CAN SKIP THIS STEP</span><span>STEP {activeStepIndex + 1} OF {selectedJourney.steps.length}</span></> : <span>{isDone ? 'CERTIFICATION RECORDED' : isCurrent ? 'YOUR NEXT MILESTONE' : `MILESTONE ${activeStepIndex + 1}`} · STEP {activeStepIndex + 1} OF {selectedJourney.steps.length}</span>}
                </div>
                <h3>{step.name} <small>{step.exam}</small></h3>
                <p>{step.optional && !isDone ? 'This foundation is optional. You can skip it and continue to the certification path.' : credential ? `${credential.verification_status ?? credential.verification ?? 'Recorded'} · ${credential.source_status ?? credential.source ?? 'Learner account'}${credential.earned_at ? ` · earned ${new Date(credential.earned_at).toLocaleDateString()}` : credential.issued_at ? ` · earned ${new Date(credential.issued_at).toLocaleDateString()}` : ''}.` : step.note}</p>
                {matchingCourse ? <button type="button" className="roadmap-step-course-link" onClick={() => onCoursePath(matchingCourse.id)}><BookOpen size={15}/>{courseActionLabel}<ArrowRight size={14}/></button> : step.url ? <a className="roadmap-step-official-link" href={step.url} target="_blank" rel="noreferrer">Open official certification page<ArrowRight size={14}/></a> : null}
              </div>
              <div className="roadmap-step-detail-action"><span className={`roadmap-status ${isDone ? 'complete' : isCurrent ? 'in-progress' : ''} ${step.optional ? 'optional' : ''}`}>{isDone ? 'Certified' : step.optional ? 'Optional · can skip' : isCurrent ? 'Start here' : 'Coming next'}</span></div>
            </article>
          })()}
        </section>
        <p className="journey-footnote">Completed milestones are matched automatically from certifications recorded on your learner account. Suggested routes can vary by provider; use the official links to verify current requirements.</p>
      </>}</>}
    </>}
    </>}
  </div>
}

function CredentialDirectory({ provider, courses, onCoursePath, courseActionLabel }: { provider: Provider; courses: Pick<Certification, 'id' | 'provider' | 'name' | 'credentials'>[]; onCoursePath: (pathId: string) => void; courseActionLabel: string }) {
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState('')
  const [area, setArea] = useState('')
  const [status, setStatus] = useState('')
  const [items, setItems] = useState<any[]>([])
  const [pathways, setPathways] = useState<any[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    setBusy(true)
    void api.providers().then(rows => {
      const found = recordList(rows).find((item: any) => String(item.name).toLowerCase() === provider.toLowerCase() || (provider === 'Microsoft Azure' && /azure|microsoft/i.test(item.name)))
      if (!found) throw new Error(`No ${provider} catalog is available.`)
      return Promise.all([api.credentials({ provider_id: found.id, ...(area ? { area } : {}), ...(level ? { level } : {}), ...(status ? { status } : {}), ...(query ? { search: query } : {}), limit: 100, offset: 0 }), api.credentialPathways(String(found.id)).catch(() => [])])
    }).then(([result, pathwayRows]) => { if (active) { const groups = recordList(result); setItems(groups.flatMap((group: any) => Array.isArray(group.items) ? group.items.map((item: any) => ({ ...item, area: item.area ?? group.area, level: item.level ?? group.level })) : [group])); setPathways(recordList(pathwayRows)); setError('') } }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not load credentials.') }).finally(() => { if (active) setBusy(false) })
    return () => { active = false }
  }, [provider, query, level, area, status])
  const areas = [...new Set(items.map(item => item.area).filter(Boolean))]
  return <section className="microsoft-directory"><div className="directory-intro"><div><div className="eyebrow spaced">{provider.toUpperCase()} CREDENTIAL DIRECTORY</div><h2>Find a credential for your next move</h2><p>Browse the credential catalog and use the status dates supplied by the provider data.</p></div><span className="directory-count"><b>{items.length}</b> results</span></div><div className="directory-tools"><label className="search-field"><Search size={17}/><input aria-label="Search credentials" placeholder="Search by exam code or name" value={query} onChange={event => setQuery(event.target.value)}/></label><label className="select-field"><span className="sr-only">Filter by level</span><select value={level} onChange={event => setLevel(event.target.value)}><option value="">All levels</option>{[...new Set(items.map(item => item.level).filter(Boolean))].map(item => <option key={item}>{item}</option>)}</select></label><label className="select-field"><span className="sr-only">Filter by status</span><select value={status} onChange={event => setStatus(event.target.value)}><option value="">All statuses</option>{[...new Set(items.map(item => item.status).filter(Boolean))].map(item => <option key={item}>{item}</option>)}</select></label></div>{areas.length > 0 && <div className="directory-areas"><button className={!area ? 'selected' : ''} onClick={() => setArea('')}>All areas</button>{areas.map(item => <button key={item} className={area === item ? 'selected' : ''} onClick={() => setArea(item)}>{item}</button>)}</div>}{pathways.length > 0 && <section className="aws-roadmaps"><div className="directory-intro"><div><div className="eyebrow spaced">SUGGESTED PATHWAYS</div><h2>Credential pathways</h2></div></div><div className="aws-roadmap-grid">{pathways.map((pathway, index) => <article className="aws-roadmap-card" key={pathway.id ?? index}><h3>{pathway.name ?? pathway.title ?? pathway.role}</h3><ol>{(pathway.steps ?? pathway.credentials ?? []).map((step: any, stepIndex: number) => <li key={step.credential_id ?? step.exam_code ?? stepIndex}><span>{stepIndex + 1}</span>{step.credential_name ?? step.name ?? credentialCode(step)}</li>)}</ol></article>)}</div></section>}{error ? <div className="empty-state" role="alert"><p>{error}</p></div> : busy ? <div className="loading"><span>Loading credentials…</span></div> : items.length ? <div className="credential-grid">{items.map((item, index) => { const statusDate = item.status_date ?? item.status_effective_date ?? item.retirement_date ?? item.effective_date; const credentialName = String(item.credential_name ?? item.name ?? ''); const credentialIdentity = [credentialCode(item), credentialName].map(normalizeCredential).filter(Boolean); const providerIdentity = normalizeCredential(provider); const matchingCourse = courses.find(course => { const courseProviderIdentity = normalizeCredential(course.provider); const providersMatch = courseProviderIdentity === providerIdentity || courseProviderIdentity.includes(providerIdentity) || providerIdentity.includes(courseProviderIdentity); return providersMatch && [course.name, ...(course.credentials ?? []).flatMap(credential => [credential.code, credential.name])].some(value => credentialIdentity.includes(normalizeCredential(value ?? ''))); }); return <article className="credential-card" key={item.credential_id ?? item.id ?? index}><div className="credential-card-top"><span className="directory-credential-icon"><Award size={18}/></span><span className="exam-code">{credentialCode(item) || 'Credential code unavailable'}</span></div><h5>{credentialName}</h5><span className={`credential-status ${String(item.status).toLowerCase()}`}><span/>{item.status ?? 'Status unavailable'}{statusDate ? ` · ${statusDate}` : ''}</span>{matchingCourse ? <button type="button" className="credential-course-action" onClick={() => onCoursePath(matchingCourse.id)}><BookOpen size={14}/>{courseActionLabel}<ArrowRight size={13}/></button> : item.url && <a href={item.url} target="_blank" rel="noreferrer">Official details <ArrowRight size={13}/></a>}</article> })}</div> : <div className="empty-state"><Search size={24}/><h3>No credentials found</h3><p>The backend returned no matching catalog entries.</p></div>}</section>
}

function Settings({ email, usesGoogle, onDeleteAccount }: {
  email: string
  usesGoogle: boolean
  onDeleteAccount: (confirmation: string) => Promise<void>
}) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [sessionsBusy, setSessionsBusy] = useState(false)
  const [sessionsMessage, setSessionsMessage] = useState('')
  const [sessionsError, setSessionsError] = useState('')
  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (newPassword.length < 8 || newPassword !== confirmPassword || passwordBusy) return
    setPasswordBusy(true); setPasswordError(''); setPasswordMessage('')
    try {
      const result = await api.changePassword(currentPassword, newPassword)
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('')
      setPasswordMessage(`Password updated. Signed out ${result.revoked_sessions} other session${result.revoked_sessions === 1 ? '' : 's'}.`)
    } catch (reason) {
      setPasswordError(reason instanceof Error ? reason.message : 'Could not update your password.')
    } finally { setPasswordBusy(false) }
  }
  const revokeOtherSessions = async () => {
    if (sessionsBusy) return
    setSessionsBusy(true); setSessionsError(''); setSessionsMessage('')
    try {
      const result = await api.revokeOtherSessions()
      setSessionsMessage(result.revoked_sessions ? `Signed out ${result.revoked_sessions} other session${result.revoked_sessions === 1 ? '' : 's'}. This device remains signed in.` : 'There are no other active sessions.')
    } catch (reason) {
      setSessionsError(reason instanceof Error ? reason.message : 'Could not sign out other sessions.')
    } finally { setSessionsBusy(false) }
  }

  return <><PageIntro compact eyebrow="ACCOUNT" title="Settings" description="Manage your account security."/><section className="settings-section settings-security-section"><div className="settings-section-heading"><span className="settings-title-icon"><ShieldCheck size={18}/></span><div><h2>Password and security</h2><p>{usesGoogle ? 'Manage your Google sign-in and Cloud Learning sessions.' : 'Update your password or sign out sessions on other devices.'}</p></div></div>{usesGoogle ? <div className="settings-sessions-row">
    <div><h3>Google password</h3><p>Change the password you use to sign in with Google in your Google Account settings.</p></div>
    <a className="button subtle-button" href="https://myaccount.google.com/signinoptions/password" target="_blank" rel="noopener noreferrer">Change Google password</a>
  </div> : <form className="settings-password-form" onSubmit={event => void changePassword(event)}><h3>Change password</h3><p>Enter your current password and choose a new password with at least 8 characters. If you sign in with Google or Microsoft, change that password through your provider.</p><label htmlFor="settings-current-password">Current password</label><input id="settings-current-password" type="password" autoComplete="current-password" value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} required disabled={passwordBusy}/><label htmlFor="settings-new-password">New password</label><input id="settings-new-password" type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={event => setNewPassword(event.target.value)} required disabled={passwordBusy}/><label htmlFor="settings-confirm-password">Confirm new password</label><input id="settings-confirm-password" type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} required disabled={passwordBusy}/>{newPassword && confirmPassword && newPassword !== confirmPassword && <p className="settings-security-error" role="alert">The new passwords do not match.</p>}{passwordError && <p className="settings-security-error" role="alert">{passwordError}</p>}{passwordMessage && <p className="settings-security-success" role="status">{passwordMessage}</p>}<button className="button primary" type="submit" disabled={passwordBusy || newPassword.length < 8 || newPassword !== confirmPassword}>{passwordBusy ? 'Updating…' : 'Update password'}</button></form>}<div className="settings-sessions-row"><div><h3>Other signed-in sessions</h3><p>Sign out every other device. This device will stay signed in.</p>{sessionsError && <p className="settings-security-error" role="alert">{sessionsError}</p>}{sessionsMessage && <p className="settings-security-success" role="status">{sessionsMessage}</p>}</div><button className="button subtle-button" type="button" onClick={() => void revokeOtherSessions()} disabled={sessionsBusy}>{sessionsBusy ? 'Signing out…' : 'Sign out other sessions'}</button></div><p className="settings-security-note">Two-factor authentication is not available yet.</p></section><AccountDeletion email={email} usesGoogle={usesGoogle} onDeleteAccount={onDeleteAccount}/></>
}

export function PathView({ path, progress, courseComplete, hasCertificate, onViewCertificate, onTopic, onBack }: { path: Certification; progress: LearnerProgress; courseComplete: boolean; hasCertificate: boolean; onViewCertificate: () => void; onTopic: (id: string) => void; onBack: () => void }) {
  return <div className="cp-compact-path-page">
    <AdventurePath key={path.id} path={path} progress={progress} onTopic={onTopic} intro={<>
      <button className="back-link" onClick={onBack}><ArrowLeft size={15}/>All learning tracks</button>
      <header className="adv-page-intro is-compact"><div className="adv-intro-copy"><h1>{path.name}</h1></div></header>
      {(hasCertificate || courseComplete) && <div className="adv-completion-note"><CheckCircle2 size={21}/><div><b>{hasCertificate ? 'Completed · Your adventure is yours to revisit.' : 'Required lessons complete'}</b><p>{hasCertificate ? 'Review completed topics without changing your completion. Pass each remaining topic quiz to unlock the next stop.' : 'Your certificate is prepared automatically after all required topic quizzes are passed.'}</p></div>{hasCertificate && <button className="button subtle-button" onClick={onViewCertificate}>View your certificate <Award size={16}/></button>}</div>}
    </>}/>
  </div>
}

function Lesson({ path, topic, online, status, offlineSaved, offlineSaving, offlineUpdatedAt, offlineError, onSaveOffline, aiEnabled, aiBlockMessage, readingUpgrade, readingTokensRemaining, setSimpleOpen, chatOpen, chatWidth, setChatWidth, onAiUsageChanged, onExplainSimply, onRealWorldExample, initialPrompt, onChatClose, onBack, onQuiz, previousTopic, onNext }: { path: Certification; topic: Topic; online: boolean; status: string; offlineSaved: boolean; offlineSaving: boolean; offlineUpdatedAt: string | null; offlineError: string; onSaveOffline: () => void; aiEnabled: boolean; aiBlockMessage: string; readingUpgrade: boolean; readingTokensRemaining?: number; setSimpleOpen: (b: boolean) => void; chatOpen: boolean; chatWidth: number; setChatWidth: (width: number) => void; onAiUsageChanged: () => void; onExplainSimply: () => void; onRealWorldExample: () => void; initialPrompt: { id: number; topicId: string; prompt: string } | null; onChatClose: () => void; onBack: () => void; onQuiz: () => void; previousTopic?: { title: string; onReview: () => void }; onNext?: () => void }) {
  const lessonFrameRef = useRef<HTMLIFrameElement | null>(null)
  const lessonFrameToken = useRef(crypto.randomUUID()).current
  const wasChatOpen = useRef(chatOpen)
  const frameDocument = useMemo(() => topic.contentHtml ? safeLessonPreviewDocument(topic.contentHtml, lessonFrameToken) : '', [topic.contentHtml, lessonFrameToken])
  const topicNumber = Math.max(0, path.topics.findIndex(item => item.id === topic.id)) + 1
  const lessonCredential = path.credentials?.find(item => item.code)?.code || path.name
  useLayoutEffect(() => {
    const frame = lessonFrameRef.current
    if (!frame || !topic.contentHtml) return
    frame.style.height = '900px'
    const onFrameMessage = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow) return
      const message = event.data as { type?: string; token?: string; height?: number } | null
      if (!message || message.type !== 'cloudpath:lesson-height' || message.token !== lessonFrameToken || !Number.isFinite(message.height)) return
      frame.style.height = `${Math.max(1, Math.ceil(message.height as number))}px`
    }
    window.addEventListener('message', onFrameMessage)
    return () => {
      window.removeEventListener('message', onFrameMessage)
    }
  }, [topic.id, topic.contentHtml, lessonFrameToken])
  useEffect(() => {
    if (wasChatOpen.current && !chatOpen) onAiUsageChanged()
    wasChatOpen.current = chatOpen
  }, [chatOpen, onAiUsageChanged])
  return <><div className="lesson-reader-topbar"><button className="back-link" onClick={onBack}><ArrowLeft size={15}/>{path.name}</button><LessonToolbar duration={topic.duration} status={status} offlineSaved={offlineSaved} offlineSaving={offlineSaving} offlineUpdatedAt={offlineUpdatedAt} offlineError={offlineError} onSaveOffline={onSaveOffline}/></div><div className="lesson-document-meta" aria-label="Lesson details"><span className="lesson-meta-tag lesson-meta-brand">Cloud Notes</span><span className="lesson-meta-tag">{lessonCredential}</span><span className="lesson-meta-tag">{path.name} · Topic {topicNumber} of {path.topics.length}</span><span className="lesson-meta-tag">{path.level} lesson</span></div>{previousTopic && <nav className="lesson-review-navigation" aria-label="Review a previous topic"><button className="button subtle-button" type="button" onClick={previousTopic.onReview}><ArrowLeft size={15}/> Review {previousTopic.title}</button></nav>}<div className={`lesson-layout ${chatOpen ? 'lesson-chat-active' : ''} ${topic.contentHtml ? 'has-rich-content' : ''}`}><article className="lesson-body">{!topic.contentHtml && <header className="lesson-fallback-heading"><h1>{topic.title}</h1></header>}<div className="lesson-content">{frameDocument && <iframe ref={lessonFrameRef} className="lesson-html-content" title={`${topic.title} lesson content`} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" srcDoc={frameDocument}/>}<div className="lesson-section"><div className="section-kicker"><span className="section-number">01</span> THE IDEA</div><h2>What you’ll learn</h2><p>{topic.summary}</p><div className="callout"><span className="callout-icon"><Cloud size={18}/></span><p>{topic.example}</p></div></div><div className="lesson-section"><div className="section-kicker"><span className="section-number">02</span> KEY LANGUAGE</div><h2>Terms to know</h2>{topic.keyTerms.length ? <div className="term-list">{topic.keyTerms.map((term, i) => <div className="term-row" key={term}><span className="term-bullet">{String(i + 1).padStart(2, '0')}</span><span><b>{term}</b></span></div>)}</div> : <p>No key terms are published for this topic.</p>}</div><section className="simple-panel ai-topic-helper"><div className="ai-topic-helper-heading"><span className="simple-icon"><MessageCircle size={16}/></span><div><b>Study help</b><small>{aiEnabled ? `Ask about ${topic.title} in clear, beginner-friendly language.` : aiBlockMessage}</small></div></div>{readingUpgrade && <a className="button subtle-button" href="/subscribe">Get more reading AI with Premium</a>}<div className="ai-topic-helper-actions"><button type="button" className="text-link" disabled={!aiEnabled} title={!aiEnabled ? aiBlockMessage : undefined} onClick={() => { setSimpleOpen(false); onExplainSimply() }}>Explain in simple English <ArrowRight size={15}/></button><button type="button" className="text-link" disabled={!aiEnabled} title={!aiEnabled ? aiBlockMessage : undefined} onClick={onRealWorldExample}>Show a real-world example <ArrowRight size={15}/></button></div></section><div className="lesson-section docs-section"><div className="section-kicker"><span className="section-number">03</span> KEEP EXPLORING</div><h2>Official documentation</h2><p className="docs-note">Resources published for this topic.</p><div className="doc-list">{topic.docs.map((doc, i) => <a className="doc-link" key={`${doc.title}-${i}`} href={doc.url} target="_blank" rel="noreferrer"><span className="doc-icon"><BookOpen size={16}/></span><span><b>{doc.title}</b><small>{doc.provider} <i>·</i> {doc.topic}</small></span><ArrowRight size={16}/></a>)}</div></div><div className="lesson-footer"><button className="button primary" disabled={!online} title={!online ? "A network connection is required to load and submit the topic quiz." : undefined} onClick={onQuiz}><ListChecks size={16}/>{online ? "Take topic quiz" : "Quiz needs internet"} <ArrowRight size={16}/></button>{onNext && <button className="text-link" disabled={status !== 'Mastered'} title={status !== 'Mastered' ? 'Pass this topic quiz to unlock the next topic.' : undefined} onClick={onNext}>{status === 'Mastered' ? 'Continue to next topic' : 'Pass quiz to unlock next topic'} <ArrowRight size={15}/></button>}</div></div></article><LessonChat key={`${path.id}:${topic.id}`} path={path} topic={topic} open={chatOpen} aiEnabled={aiEnabled} aiBlockMessage={aiBlockMessage} readingUpgrade={readingUpgrade} readingTokensRemaining={readingTokensRemaining} onUsageChanged={onAiUsageChanged} width={chatWidth} setWidth={setChatWidth} initialPrompt={initialPrompt} onClose={onChatClose}/></div><div className={`lesson-bot-launcher${chatOpen ? ' is-open' : ''}`}><span className="lesson-bot-prompt"><i/> {chatOpen ? 'Minimize study bot' : 'Need a simple explanation? Ask Bot'}</span><button type="button" className="lesson-bot-button" aria-label={chatOpen ? 'Minimize study bot' : 'Open study bot'} title={aiEnabled ? 'Ask Cloud Learning' : aiBlockMessage} onClick={() => { if (chatOpen) onChatClose(); else if (aiEnabled) { setSimpleOpen(false); onExplainSimply() } }}><span className="lesson-bot-ripple"/><svg viewBox="0 0 64 64" aria-hidden="true"><line x1="32" y1="9" x2="32" y2="18" stroke="#e0e7ff" strokeWidth="3" strokeLinecap="round"/><circle className="lesson-bot-antenna" cx="32" cy="8" r="4.5" fill="#38bdf8"/><rect x="9" y="26" width="5" height="12" rx="2.5" fill="#bae6fd"/><rect x="50" y="26" width="5" height="12" rx="2.5" fill="#bae6fd"/><rect x="13" y="18" width="38" height="30" rx="12" fill="#fff"/><rect x="18" y="23" width="28" height="20" rx="8" fill="#172b4d"/><circle className="lesson-bot-eye" cx="26" cy="31.5" r="3.2" fill="#38bdf8"/><circle className="lesson-bot-eye" cx="38" cy="31.5" r="3.2" fill="#38bdf8"/><path d="M 27 37.5 Q 32 41.5 37 37.5" stroke="#a5b4fc" strokeWidth="2.2" strokeLinecap="round" fill="none"/></svg></button></div></>
}

function TutorBotAvatar() {
  return <svg className="tutor-bot-avatar" viewBox="0 0 48 48" aria-hidden="true"><line x1="24" y1="6" x2="24" y2="13" stroke="#dbeafe" strokeWidth="2.5" strokeLinecap="round"/><circle className="lesson-bot-antenna" cx="24" cy="5" r="3" fill="#38bdf8"/><rect x="10" y="13" width="28" height="22" rx="8" fill="#fff"/><rect x="14" y="17" width="20" height="14" rx="5" fill="#172b4d"/><circle className="lesson-bot-eye" cx="19.5" cy="23.5" r="2.3" fill="#38bdf8"/><circle className="lesson-bot-eye" cx="28.5" cy="23.5" r="2.3" fill="#38bdf8"/><path d="M20.5 27.5 Q24 30 27.5 27.5" stroke="#a5b4fc" strokeWidth="1.8" strokeLinecap="round" fill="none"/></svg>
}

function LessonChat({ path, topic, open, aiEnabled, aiBlockMessage, readingUpgrade, readingTokensRemaining, onUsageChanged, width, setWidth, initialPrompt, onClose }: { path: Certification; topic: Topic; open: boolean; aiEnabled: boolean; aiBlockMessage: string; readingUpgrade: boolean; readingTokensRemaining?: number; onUsageChanged: () => void; width: number; setWidth: (width: number) => void; initialPrompt: { id: number; topicId: string; prompt: string } | null; onClose: () => void }) {
  const [messages, setMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([{ role: 'assistant', content: `I can help you understand ${topic.title}. Ask me a question about this lesson.` }])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [conversationId, setConversationId] = useState<string | null>(null)
  const messagesRef = useRef<HTMLDivElement | null>(null)
  const followLatestRef = useRef(true)
  const [showScrollToLatest, setShowScrollToLatest] = useState(false)
  const resizeState = useRef<{ startX: number; startWidth: number } | null>(null)
  const stopResizeRef = useRef<(() => void) | null>(null)
  const submittedPromptRef = useRef<number | null>(null)
  const wasOpenRef = useRef(open)
  useEffect(() => () => stopResizeRef.current?.(), [])
  useEffect(() => { if (open && aiEnabled && initialPrompt && submittedPromptRef.current !== initialPrompt.id) { submittedPromptRef.current = initialPrompt.id; void sendMessage(initialPrompt.prompt, false) } }, [open, aiEnabled, initialPrompt?.id])
  useEffect(() => {
    if (open && !wasOpenRef.current) followLatestRef.current = true
    wasOpenRef.current = open
  }, [open])
  useEffect(() => {
    if (!open) return
    if (followLatestRef.current) {
      const messagesElement = messagesRef.current
      if (messagesElement) messagesElement.scrollTop = messagesElement.scrollHeight
      setShowScrollToLatest(false)
    }
  }, [messages, sending, open])
  const onMessagesScroll = () => {
    const element = messagesRef.current
    if (!element) return
    const atLatest = element.scrollHeight - element.scrollTop - element.clientHeight < 48
    followLatestRef.current = atLatest
    setShowScrollToLatest(!atLatest)
  }
  const scrollToLatest = () => {
    const element = messagesRef.current
    if (!element) return
    followLatestRef.current = true
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
    setShowScrollToLatest(false)
  }
  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    stopResizeRef.current?.()
    const target = event.currentTarget
    const pointerId = event.pointerId
    target.setPointerCapture(pointerId)
    const start = { startX: event.clientX, startWidth: width }
    resizeState.current = start
    const move = (moveEvent: PointerEvent) => { if (moveEvent.pointerId !== pointerId || !resizeState.current) return; setWidth(Math.min(Math.max(start.startWidth + start.startX - moveEvent.clientX, 300), Math.min(760, window.innerWidth - 340))) }
    const stop = (endEvent?: PointerEvent) => {
      if (endEvent && endEvent.pointerId !== pointerId) return
      resizeState.current = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', onPointerEnd)
      window.removeEventListener('pointercancel', onPointerEnd)
      window.removeEventListener('blur', onWindowBlur)
      target.removeEventListener('lostpointercapture', onPointerEnd)
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId)
      stopResizeRef.current = null
    }
    const onPointerEnd = (endEvent: PointerEvent) => stop(endEvent)
    const onWindowBlur = () => stop()
    stopResizeRef.current = stop
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', onPointerEnd)
    window.addEventListener('pointercancel', onPointerEnd)
    window.addEventListener('blur', onWindowBlur)
    target.addEventListener('lostpointercapture', onPointerEnd)
  }
  const sendMessage = async (rawMessage: string, showUserMessage = true) => {
    const message = rawMessage.trim()
    if (!message || sending) return
    if (!aiEnabled) { setError(aiBlockMessage); return }
    const nextMessages = showUserMessage ? [...messages, { role: 'user' as const, content: message }] : messages
    let streamedText = ''
    setMessages([...nextMessages, { role: 'assistant', content: '' }]); setDraft(''); setSending(true); setError('')
    const appendDelta = (event: { event: string; data: Record<string, unknown> | string }) => {
      if (event.event !== 'delta') return
      const delta = typeof event.data === 'string' ? event.data : String(event.data.text ?? '')
      if (!delta) return
      streamedText += delta
      setMessages(current => current.map((item, index) => index === current.length - 1 && item.role === 'assistant' ? { ...item, content: streamedText } : item))
    }
    try {
      let finalAnswer = ''
      let nextConversationId = conversationId ?? undefined
      await api.tutorStream({ path_id: path.id, topic_id: topic.id, message, history: messages.slice(1).slice(-12).map(item => ({ role: item.role, content: item.content })), ...(conversationId ? { conversation_id: conversationId } : {}) }, event => {
        if (typeof event.data === 'string') return
        if ((event.event === 'meta' || event.event === 'done') && typeof event.data.conversation_id === 'string') nextConversationId = event.data.conversation_id
        if (event.event === 'done' && typeof event.data.answer === 'string') finalAnswer = event.data.answer
        appendDelta(event)
      })
      if (nextConversationId) setConversationId(nextConversationId)
      if (finalAnswer) setMessages(current => current.map((item, index) => index === current.length - 1 && item.role === 'assistant' ? { ...item, content: finalAnswer } : item))
    } catch (reason) {
      setMessages(current => current.map((item, index) => index === current.length - 1 && item.role === 'assistant' && !item.content ? { ...item, content: 'I couldn’t get a response just now.' } : item))
      setError(reason instanceof Error ? reason.message : 'Cloud Learning could not answer right now.')
    }
    finally { setSending(false); onUsageChanged() }
  }
  const send = async (event: React.FormEvent<HTMLFormElement>) => { event.preventDefault(); await sendMessage(draft) }
  return <aside className={`lesson-chat-panel ${open ? 'open' : 'closed'}`} style={{ width: open ? width : 0 }} aria-hidden={!open}>
    {open && <>
      <div className="lesson-chat-resize" role="separator" aria-label="Resize chat panel" aria-orientation="vertical" aria-valuemin={300} aria-valuemax={Math.min(760, window.innerWidth - 340)} aria-valuenow={width} tabIndex={0} onKeyDown={event => { if (event.key === 'ArrowLeft') { event.preventDefault(); setWidth(Math.min(width + 24, Math.min(760, window.innerWidth - 340))) } else if (event.key === 'ArrowRight') { event.preventDefault(); setWidth(Math.max(300, width - 24)) } }} onPointerDown={startResize}><GripVertical size={16}/></div>
      <header className="lesson-chat-header"><span className="lesson-chat-avatar"><TutorBotAvatar/></span><div className="lesson-chat-heading"><b>Ask Cloud Learning <i className="lesson-chat-online-dot"/></b><small>{readingTokensRemaining != null ? `${readingTokensRemaining.toLocaleString()} reading tokens left today` : 'Ask about this lesson'}</small></div><button className="icon-button" onClick={onClose} aria-label="Minimize study bot" title="Minimize study bot">—</button></header>
      <div className="lesson-chat-quick-prompts" aria-label="Quick prompts"><button type="button" disabled={!aiEnabled || sending} onClick={() => void sendMessage(`Explain “${topic.title}” in simple English, using short sentences and one familiar everyday analogy.`)}>✨ Simple English</button><button type="button" disabled={!aiEnabled || sending} onClick={() => void sendMessage(`Give me one clear real-world example of “${topic.title}” and explain how each part maps to the concept.`)}>🥐 Real Example</button><button type="button" disabled={!aiEnabled || sending} onClick={() => void sendMessage(`Explain how billing works for “${topic.title}” in simple English. Describe pay-as-you-go, what usage affects the cost, and give one clear everyday example.`)}>💳 How Billing Works</button></div>
      <div className="lesson-chat-messages" ref={messagesRef} onScroll={onMessagesScroll} aria-live="polite">{messages.map((item, index) => <div className={`lesson-chat-message ${item.role}`} key={`${item.role}-${index}`}><span>{item.role === 'assistant' ? 'CLOUD BOT' : 'YOU'}</span>{item.role === 'assistant' ? <MarkdownMessage content={item.content}/> : <p>{item.content}</p>}</div>)}{sending && <div className="lesson-chat-message assistant typing"><span>CLOUD BOT</span><p>Putting together an answer…</p></div>}</div>
      {showScrollToLatest && <button type="button" className="lesson-chat-scroll-bottom" onClick={scrollToLatest} aria-label="Scroll to latest message" title="Scroll to latest message"><ArrowDown size={19}/></button>}
      {error && <p className="lesson-chat-error" role="alert">{error}</p>}
      {!aiEnabled && <p className="lesson-chat-error" role="status">{aiBlockMessage}{readingUpgrade && <> <a href="/subscribe">View Premium plans</a></>}</p>}
      <form className="lesson-chat-form" onSubmit={send}><textarea aria-label="Ask about this lesson" rows={2} placeholder={aiEnabled ? 'Ask a question about this lesson…' : 'Study help is unavailable'} value={draft} disabled={!aiEnabled} onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }}/><button className="button primary" type="submit" disabled={!aiEnabled || sending || !draft.trim()} aria-label="Send message">{sending ? 'Sending…' : <>Send <Send size={15}/></>}</button></form>
      <small className="lesson-chat-context">Answers are grounded in {topic.title}.</small>
    </>}
  </aside>
}


export function CourseCertificateViewer({ learnerId, certificate, onClose }: { learnerId: string; certificate: CourseCertificate; onClose: () => void }) {
  const valid = certificate.validityStatus === 'valid'
  const printCertificate = () => { const card = document.getElementById(`course-certificate-${certificate.id}`); card?.classList.add('printing'); window.print(); card?.classList.remove('printing') }

  return <div className="certificate-viewer-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}><section className="certificate-viewer-dialog" role="dialog" aria-modal="true" aria-labelledby="certificate-viewer-title"><div className="certificate-viewer-toolbar"><span><Award size={17}/> Certificate details</span><button className="icon-button" aria-label="Close certificate" onClick={onClose}><X size={18}/></button></div><h2 id="certificate-viewer-title" className="sr-only">Certificate of Achievement</h2><CertificateArtwork learnerId={learnerId} certificate={certificate}/><div className="certificate-viewer-actions"><span className={`certificate-status-note ${valid ? 'valid' : 'expired'}`}>{valid ? 'This certificate is currently valid.' : 'This certificate has expired.'}</span><div><button className="button subtle-button" onClick={onClose}>Close</button><button className="button primary" onClick={printCertificate}><Award size={15}/>Print certificate</button><CertificateDownload learnerId={learnerId} certificate={certificate}/></div></div><CertificateShare key={certificate.id} learnerId={learnerId} certificate={certificate}/></section></div>
}

function Profile({ aiUsage, identity, offlineLessonCount, onOffline, online, catalog, progress, certificates, externalCertifications, learnerId, overall, onCertificationsChanged, onPath, onExplore }: { aiUsage: AiUsageSummary | null; identity: ReactNode; offlineLessonCount: number; onOffline: () => void; online: boolean; catalog: Certification[]; progress: LearnerProgress; certificates: CourseCertificate[]; externalCertifications: any[]; learnerId: string; overall: number; onCertificationsChanged: () => Promise<void>; onPath: (id: string) => void; onExplore: () => void; }) {
  const [selectedCertificate, setSelectedCertificate] = useState<CourseCertificate | null>(null)
  return <><AdventureProfile aiUsage={aiUsage} identity={identity} catalog={catalog} progress={progress} certificates={certificates} overall={overall} offlineLessonCount={offlineLessonCount} onOffline={onOffline} onPath={onPath} onExplore={onExplore} onCertificate={setSelectedCertificate}
    walletContent={<CoinWalletPanel online={online}/>}
    planningContent={<LearnerFeatures learnerId={learnerId} catalog={catalog}/>}
    externalContent={<VendorCertifications learnerId={learnerId} items={externalCertifications} onChanged={onCertificationsChanged}/>}/>
    {selectedCertificate && <CourseCertificateViewer learnerId={learnerId} certificate={selectedCertificate} onClose={() => setSelectedCertificate(null)}/>}</>
}

function VendorCertifications({ learnerId, items, onChanged }: { learnerId: string; items: any[]; onChanged: () => Promise<void> }) {
  const blank = { provider: 'AWS', credential_name: '', exam_code: '', earned_at: '', expires_at: '' }
  const [form, setForm] = useState(blank)
  const [editing, setEditing] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('')
    const body = { ...form, expires_at: form.expires_at || null }
    try { if (editing) await api.updateCertification(learnerId, editing, body); else await api.addCertification(learnerId, body); await onChanged(); setEditing(''); setForm(blank); setMessage('Certification saved.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save certification.') }
    finally { setBusy(false) }
  }
  const edit = (item: any) => { setEditing(String(item.id ?? item.certification_id)); setForm({ provider: item.provider ?? 'AWS', credential_name: item.credential_name ?? item.name ?? '', exam_code: item.exam_code ?? '', earned_at: String(item.earned_at ?? item.issued_at ?? '').slice(0, 10), expires_at: String(item.expires_at ?? '').slice(0, 10) }) }
  const remove = async (item: any) => { setBusy(true); setError(''); try { await api.deleteCertification(learnerId, String(item.id ?? item.certification_id)); await onChanged(); setMessage('Certification removed.') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not remove certification.') } finally { setBusy(false) } }
  return <section className="profile-card vendor-certifications"><div className="section-heading compact"><div><div className="eyebrow spaced">VENDOR CREDENTIALS</div><h2>External certifications</h2></div><Award className="heading-icon" size={19}/></div><p>Manage provider certifications separately from Cloud Learning course completion certificates.</p>{items.length ? <div className="course-certificate-list">{items.map((item, index) => <article className="course-certificate-open vendor-cert-item" key={item.id ?? item.certification_id ?? index}><span className="certificate-open-icon"><Award size={19}/></span><span className="certificate-open-copy"><b>{item.credential_name ?? item.name}</b><small>{item.provider}{item.exam_code ? ` · ${item.exam_code}` : ''} · Earned {item.earned_at ?? item.issued_at ?? 'date unavailable'}</small><small>Verification: {item.verification_status ?? item.verification ?? 'unknown'} · Source: {item.source_status ?? item.source ?? 'unknown'}{item.expires_at ? ` · Expires ${item.expires_at}` : ''}</small></span><span><button className="text-link" type="button" onClick={() => edit(item)}>Edit</button><button className="text-link" type="button" disabled={busy} onClick={() => void remove(item)}>Remove</button></span></article>)}</div> : <p className="profile-empty-copy">No external certifications have been added.</p>}<form className="vendor-cert-form" onSubmit={save}><h3>{editing ? 'Update certification' : 'Add a certification'}</h3><label>Provider<select value={form.provider} onChange={event => setForm(value => ({ ...value, provider: event.target.value }))}><option>AWS</option><option>Microsoft Azure</option><option>Google Cloud</option></select></label><label>Credential name<input required value={form.credential_name} onChange={event => setForm(value => ({ ...value, credential_name: event.target.value }))}/></label><label>Exam code<input value={form.exam_code} onChange={event => setForm(value => ({ ...value, exam_code: event.target.value }))}/></label><label>Earned date<input type="date" required value={form.earned_at} onChange={event => setForm(value => ({ ...value, earned_at: event.target.value }))}/></label><label>Expiry date (optional)<input type="date" value={form.expires_at} onChange={event => setForm(value => ({ ...value, expires_at: event.target.value }))}/></label><div><button className="button primary" type="submit" disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add certification'}</button>{editing && <button className="button subtle-button" type="button" onClick={() => { setEditing(''); setForm(blank) }}>Cancel</button>}</div>{error && <p role="alert">{error}</p>}{message && <p role="status">{message}</p>}</form></section>
}

export default App
