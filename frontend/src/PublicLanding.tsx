import { useEffect, useMemo, useState, type ComponentType } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Code2, MessageCircle, Plus, RefreshCw, Search, ThumbsUp, Trophy, X } from 'lucide-react'
import { apiRequest, profileAvatarUrl } from './api'
import './public-landing.css'
import './public-auth-modal.css'
import './public-logos.css'
import './public-auth-compact.css'
import './public-course-assets.css'
import './public-hero-motion.css'
import './public-discussions.css'
import './public-hero-centered.css'
import './public-home.css'
import LoginScreen from './LoginScreen'
import CloudLearningMark from './CloudLearningMark'
import LandingRobot from './LandingRobot'
import type { AccountUser } from './api'

type Section = 'home' | 'learn' | 'leaderboard' | 'discuss' | 'certifications'
type PublicRanking = { date: string; timezone: string; items: { rank: number; display_name: string; earned: number; avatar_url?: string | null }[] }
type PublicAnswer = { body: string; author_name: string; avatar_url?: string | null; votes: number; created_at: string }
type PublicQuestion = { id: string; title: string; body: string; author_name: string; avatar_url?: string | null; answer_count: number; votes: number; tags: string[]; course_name: string | null; answers: PublicAnswer[]; created_at: string }
type PublicQuestions = { items: PublicQuestion[] }
type PublicCourse = { id: string; provider: string; name: string; level: string; hours: number; description: string; topic_count: number; image_url: string | null; image_alt: string | null; credentials?: { id?: string; name: string; code?: string }[] }
type PublicCertificationViewProps = { certifications: never[]; courses: Pick<PublicCourse, 'id' | 'provider' | 'name' | 'credentials'>[]; onCoursePath: (pathId: string) => void; courseActionLabel?: string }

function CourseLogo({ provider, name }: { provider: string; name: string }) {
  const text = `${provider} ${name}`.toLowerCase()
  if (text.includes('azure')) return <svg viewBox="0 0 48 48" aria-label="Microsoft Azure"><path fill="#0078d4" d="M20 5h14L17 43H4z"/><path fill="#50e6ff" d="M28 27h16l-4 10H23z"/><path fill="#1490df" d="M20 5 4 43h13l9-20z"/></svg>
  if (text.includes('aws') || text.includes('amazon')) return <svg viewBox="0 0 64 48" aria-label="Amazon Web Services"><text x="5" y="29" fill="#161616" fontSize="25" fontFamily="Arial,sans-serif" fontWeight="700">aws</text><path d="M10 35c13 10 32 10 45-1" fill="none" stroke="#ff9900" strokeWidth="3.5" strokeLinecap="round"/><path d="m49 32 7 2-4 6" fill="none" stroke="#ff9900" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></svg>
  if (text.includes('google cloud') || text.includes('gcp')) return <svg viewBox="0 0 48 48" aria-label="Google Cloud"><path d="M34 18a12 12 0 0 0-21-4 11 11 0 0 0-2 21h24a9 9 0 0 0-1-17Z" fill="none" stroke="#4285f4" strokeWidth="5" strokeLinecap="round"/><path d="M12 15a12 12 0 0 1 20 2" fill="none" stroke="#34a853" strokeWidth="5" strokeLinecap="round"/><path d="M11 35a11 11 0 0 1 0-21" fill="none" stroke="#fbbc04" strokeWidth="5" strokeLinecap="round"/><path d="M13 35h20a9 9 0 0 0 7-12" fill="none" stroke="#ea4335" strokeWidth="5" strokeLinecap="round"/></svg>
  if (/python/.test(text)) return <svg viewBox="0 0 48 48" aria-label="Python"><path fill="#3776ab" d="M23 4c-9 0-10 4-10 9v5h12v3H8c-5 0-7 4-7 10s3 10 8 10h5v-7c0-5 4-8 9-8h9c4 0 6-3 6-7V13c0-6-5-9-15-9Zm-5 6a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z"/><path fill="#ffd343" d="M25 44c9 0 10-4 10-9v-5H23v-3h17c5 0 7-4 7-10s-3-10-8-10h-5v7c0 5-4 8-9 8h-9c-4 0-6 3-6 7v6c0 6 5 9 15 9Zm5-6a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z"/></svg>
  if (/html/.test(text)) return <svg viewBox="0 0 48 48" aria-label="HTML5"><path fill="#e44d26" d="M7 3h34l-3 36-14 6-14-6z"/><path fill="#f16529" d="M24 6v35l11-4 2-31z"/><path fill="#fff" d="M14 13h21l-.5 5H19l.5 4h14l-1.2 12L24 37l-8-3-1-7h5l.5 3 3.5 1 3.5-1 .4-4H15z"/></svg>
  if (/javascript|\bjs\b/.test(text)) return <svg viewBox="0 0 48 48" aria-label="JavaScript"><rect x="4" y="4" width="40" height="40" rx="5" fill="#f7df1e"/><text x="12" y="33" fill="#111" fontSize="17" fontWeight="800" fontFamily="Arial,sans-serif">JS</text></svg>
  if (/java/.test(text)) return <svg viewBox="0 0 48 48" aria-label="Java"><path d="M20 9c-5 5 7 6 1 11M27 7c-5 6 8 8 1 13" fill="none" stroke="#e76f00" strokeWidth="2.4" strokeLinecap="round"/><path d="M12 27c7-3 18-3 25 0l-3 12H16z" fill="#5382a1"/><path d="M11 26c8 3 20 3 27 0M17 41h19M20 45h12" fill="none" stroke="#5382a1" strokeWidth="2.4" strokeLinecap="round"/></svg>
  if (/c#/.test(text)) return <svg viewBox="0 0 48 48" aria-label="C sharp"><circle cx="24" cy="24" r="20" fill="#68217a"/><text x="9" y="31" fill="#fff" fontSize="18" fontWeight="800" fontFamily="Arial,sans-serif">C#</text></svg>
  if (/c\+\+/.test(text)) return <svg viewBox="0 0 48 48" aria-label="C plus plus"><circle cx="24" cy="24" r="20" fill="#00599c"/><text x="6" y="31" fill="#fff" fontSize="16" fontWeight="800" fontFamily="Arial,sans-serif">C++</text></svg>
  if (/\bc\b/.test(text)) return <svg viewBox="0 0 48 48" aria-label="C programming"><circle cx="24" cy="24" r="20" fill="#659ad2"/><text x="16" y="32" fill="#fff" fontSize="25" fontWeight="800" fontFamily="Arial,sans-serif">C</text></svg>
  if (/artificial intelligence|\bai\b/.test(text)) return <svg viewBox="0 0 48 48" aria-label="Artificial intelligence"><circle cx="24" cy="24" r="20" fill="#161616"/><path d="M15 31 22 15h4l7 16m-15-5h13M24 15v16" fill="none" stroke="#fff" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round"/></svg>
  return <span className="course-code-mark"><Code2 size={27}/></span>
}
function CourseMark({ course }: { course: PublicCourse }) {
  return course.image_url
    ? <img src={course.image_url} alt={course.image_alt || course.name} loading="lazy" onError={event => { event.currentTarget.hidden = true }}/>
    : <CourseLogo provider={course.provider} name={course.name}/>
}
function PublicAvatar({ name, imageUrl, className = '' }: { name: string; imageUrl?: string | null; className?: string }) {
  const source = profileAvatarUrl(imageUrl)
  return <span className={`public-discuss-avatar ${className}`}>{name.trim().slice(0, 1).toUpperCase() || '?'}{source && <img src={source} alt="" loading="lazy" decoding="async" onError={event => { event.currentTarget.hidden = true }}/>}</span>
}

export default function PublicLanding({ section, questionId = '', onNavigate, onOpenLearn, onCoursePath, onContinue, onCloseAuth, initialAuth = null, CertificationPathsView }: { section: Section; questionId?: string; onNavigate: (id?: string) => void; onOpenLearn: () => void; onCoursePath: (courseId: string) => void; onContinue: (account: AccountUser) => void; onCloseAuth: () => void; initialAuth?: 'signin' | 'signup' | null; CertificationPathsView: ComponentType<PublicCertificationViewProps> }) {
  const [catalog, setCatalog] = useState<PublicCourse[]>([])
  const [ranking, setRanking] = useState<PublicRanking['items']>([])
  const [questions, setQuestions] = useState<PublicQuestions['items']>([])
  const [query, setQuery] = useState('')
  const [discussionSearch, setDiscussionSearch] = useState('')
  const [discussionCourse, setDiscussionCourse] = useState('')
  const [discussionSort, setDiscussionSort] = useState<'trending' | 'newest' | 'answered' | 'unanswered' | 'votes'>('trending')
  const [discussionTag, setDiscussionTag] = useState('')
  const [discussionRefresh, setDiscussionRefresh] = useState(0)
  const [publicQuestion, setPublicQuestion] = useState<PublicQuestion | null>(null)
  const [detailAnswers, setDetailAnswers] = useState<PublicAnswer[]>([])
  const [detailNextOffset, setDetailNextOffset] = useState<number | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [answerSort, setAnswerSort] = useState<'votes' | 'newest'>('votes')
  const [error, setError] = useState('')
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | null>(initialAuth)
  const dismissAuth = () => { setAuthMode(null); onCloseAuth() }
  const openSignIn = () => setAuthMode('signin')
  const openRegister = () => setAuthMode('signup')
  useEffect(() => { if (initialAuth) setAuthMode(initialAuth) }, [initialAuth])
  useEffect(() => {
    if (!authMode) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') dismissAuth() }
    window.addEventListener('keydown', closeOnEscape)
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener('keydown', closeOnEscape) }
  }, [authMode])
  useEffect(() => { let live = true; void apiRequest<{ items: PublicCourse[] }>('/api/v1/public/catalog').then(data => { if (live) setCatalog(data.items) }).catch(() => { if (live) setError('Courses are temporarily unavailable.') }); return () => { live = false } }, [])
  useEffect(() => {
    if (section !== 'leaderboard' && section !== 'discuss') return
    let live = true
    const timezone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
    const url = section === 'leaderboard' ? `/api/v1/coins/public-leaderboard?timezone=${timezone}` : '/api/v1/discussions/public?limit=50'
    void apiRequest<PublicRanking | PublicQuestions>(url).then(data => { if (!live) return; if ('date' in data) setRanking(data.items); else setQuestions(data.items) }).catch(() => { if (live) { setRanking([]); setQuestions([]) } })
    return () => { live = false }
  }, [section, discussionRefresh])
  useEffect(() => {
    if (section !== 'discuss' || !questionId) { setPublicQuestion(null); setDetailAnswers([]); setDetailNextOffset(null); return }
    let live = true
    setPublicQuestion(null); setDetailAnswers([]); setDetailNextOffset(null)
    setDetailLoading(true); setDetailError('')
    void Promise.all([
      apiRequest<PublicQuestion>(`/api/v1/discussions/public/${encodeURIComponent(questionId)}`),
      apiRequest<{ items: PublicAnswer[]; next_offset: number | null }>(`/api/v1/discussions/public/${encodeURIComponent(questionId)}/answers?sort=${answerSort}&limit=20`),
    ]).then(([question, answerPage]) => { if (live) { setPublicQuestion(question); setDetailAnswers(answerPage.items); setDetailNextOffset(answerPage.next_offset) } })
      .catch(reason => { if (live) { setPublicQuestion(null); setDetailAnswers([]); setDetailError(reason instanceof Error ? reason.message : 'This discussion could not be loaded.') } })
      .finally(() => { if (live) setDetailLoading(false) })
    return () => { live = false }
  }, [section, questionId, discussionRefresh, answerSort])
  const filtered = useMemo(() => catalog.filter(course => `${course.name} ${course.provider} ${course.level} ${course.description}`.toLowerCase().includes(query.trim().toLowerCase())), [catalog, query])
  const title = section === 'leaderboard' ? "Today's learner leaderboard" : section === 'discuss' ? 'Community discussions' : 'Learn coding, cloud and AI'
  const visibleQuestions = useMemo(() => {
    const term = discussionSearch.trim().toLowerCase()
    return questions.filter(item => (!discussionCourse || item.course_name === discussionCourse) &&
      (!discussionTag || item.tags.includes(discussionTag)) &&
      (discussionSort !== 'unanswered' || item.answer_count === 0) &&
      (!term || `${item.title} ${item.body} ${item.author_name} ${item.tags.join(' ')} ${item.course_name ?? ''} ${item.answers.map(answer => answer.body).join(' ')}`.toLowerCase().includes(term)))
      .sort((a, b) => discussionSort === 'votes' ? b.votes - a.votes : discussionSort === 'answered' ? b.answer_count - a.answer_count : Date.parse(b.created_at) - Date.parse(a.created_at))
  }, [questions, discussionSearch, discussionCourse, discussionSort, discussionTag])
  const discussionCourses = useMemo(() => [...new Set(questions.flatMap(item => item.course_name ? [item.course_name] : []))].sort(), [questions])
  const discussionTags = useMemo(() => [...new Set(questions.flatMap(item => item.tags))].slice(0, 7), [questions])
  const loadMorePublicAnswers = async () => {
    if (!questionId || detailNextOffset === null || detailLoading) return
    setDetailLoading(true); setDetailError('')
    try {
      const page = await apiRequest<{ items: PublicAnswer[]; next_offset: number | null }>(`/api/v1/discussions/public/${encodeURIComponent(questionId)}/answers?sort=${answerSort}&limit=20&offset=${detailNextOffset}`)
      setDetailAnswers(current => [...current, ...page.items]); setDetailNextOffset(page.next_offset)
    } catch (reason) { setDetailError(reason instanceof Error ? reason.message : 'More answers could not be loaded.') }
    finally { setDetailLoading(false) }
  }
  return <div className="public-site">
    <header className="public-header"><a className="public-brand" href="/" onClick={e => { e.preventDefault(); history.pushState({}, '', '/'); window.dispatchEvent(new PopStateEvent('popstate')) }}><span className="public-brand-icon"><CloudLearningMark size={27}/></span>Cloud Learning</a>
      <nav aria-label="Main navigation"><a className={section === 'learn' ? 'active' : ''} href="/learn">Learn</a><a className={section === 'leaderboard' ? 'active' : ''} href="/leaderboard">Leaderboard</a><a className={section === 'discuss' ? 'active' : ''} href="/discussions">Discuss</a><a className={section === 'certifications' ? 'active' : ''} href="/certifications">Certifications</a></nav>
      <div className="public-auth"><button className="public-login" onClick={openSignIn}>Log in</button><button className="public-register" onClick={openRegister}>Register</button></div>
    </header>
    {section === 'home' ? <main className="public-home">
      <section className="public-home-hero">
        <div className="public-home-copy"><span className="public-kicker">FREE LEARNING FOR YOUR NEXT BIG STEP</span><h1>Learn a skill. Build your <span>next opportunity.</span></h1><p>Explore free learning paths in programming, cloud, data, AI, and more. Learn with bite-sized lessons, practise with quizzes, and get ready for the certifications you choose.</p><div className="public-home-actions"><button className="hero-cta" onClick={openRegister}>Create your free account <ArrowRight size={18}/></button><button className="public-home-secondary" onClick={onOpenLearn}>Explore all courses <BookOpen size={17}/></button></div><div className="public-home-proof"><span><BookOpen size={17}/> Free guided learning</span><span><Code2 size={17}/> Lessons and practice</span><span><Trophy size={17}/> Track your progress</span></div></div>
        <div className="public-home-visual" aria-label="A welcoming robot study companion"><LandingRobot/><span className="robot-greeting" aria-hidden="true">Hi! Ready to learn? <span>👋</span></span></div>
      </section>
    </main> : section === 'learn' ? <>
      <section className="public-hero"><div className="hero-copy"><span className="public-kicker">FREE SOFTWARE CERTIFICATION LEARNING</span><h1>Learn software skills and prepare for certifications — for free.</h1><p>Explore learning paths across cloud, programming, data, AI, and other software technologies. Study lessons, practice with quizzes, and build skills at your own pace.</p><button className="hero-cta" onClick={openRegister}>Start learning for free <ArrowRight size={18}/></button><div className="hero-proof"><span><BookOpen size={16}/> {catalog.length || '…'} {catalog.length === 1 ? 'course available' : 'courses available'}</span><span><Code2 size={16}/> Lessons · quizzes · progress</span></div></div></section>
      <main className="public-main" id="public-course-catalog"><div className="public-section-heading"><div><span className="public-kicker">START EXPLORING</span><h2>Explore all courses</h2><p>Find a course that fits what you want to learn.</p></div><span className="course-count">{filtered.length} courses</span></div>
        <label className="public-search"><Search size={18}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search courses, topics or providers"/></label>
        {error && <p className="public-error">{error}</p>}
        <div className="public-course-grid">{filtered.map(course => <article className="public-course-card" key={course.id}><div className="public-course-logo"><CourseMark course={course}/></div><span className="course-provider">{course.provider} · {course.level}</span><h3>{course.name}</h3><p>{course.description || `Build practical skills with this ${course.level.toLowerCase()} learning path.`}</p><div className="course-meta"><span><BookOpen size={14}/> {course.topic_count} lessons</span><span>{course.hours ? `${course.hours} hours` : 'Self-paced'}</span></div><button onClick={openSignIn}>View course <ArrowRight size={16}/></button></article>)}</div>
      </main>
    </> : section === 'certifications' ? <main className="public-main public-view public-certification-view"><CertificationPathsView certifications={[]} courses={catalog} courseActionLabel="Log in to start course" onCoursePath={courseId => { onCoursePath(courseId); openSignIn() }}/></main> : <main className={`public-main public-view${section === 'discuss' ? ' public-discuss-view' : ''}`}>
      {section === 'leaderboard' ? <><span className="public-kicker">CLOUD LEARNING COMMUNITY · DAILY XP</span><h1>{title}</h1><p className="public-view-lead">Learners who earn more than 10 XP today appear here, ranked by today’s XP.</p><section className="public-list">{ranking.length ? ranking.map(person => <div className="public-rank-row" key={`${person.rank}-${person.display_name}`}><span className="rank-number">{person.rank}</span><PublicAvatar name={person.display_name} imageUrl={person.avatar_url} className="rank-avatar"/><b>{person.display_name}</b><span className="rank-xp">{person.earned} XP today</span></div>) : <div className="public-empty"><Trophy/><b>No learners have reached the daily XP board yet</b><span>Earn more than 10 XP today to appear on the leaderboard.</span></div>}</section></> : questionId ? <>
        <button className="public-detail-back" onClick={() => onNavigate()}><ArrowLeft size={16}/>All discussions</button>
        {detailLoading && !publicQuestion ? <div className="public-empty"><MessageCircle/><span>Loading discussion…</span></div> : detailError && !publicQuestion ? <div className="public-empty"><MessageCircle/><b>Discussion unavailable</b><span>{detailError}</span><button onClick={() => setDiscussionRefresh(value => value + 1)}>Try again</button></div> : publicQuestion && <>
          <article className="public-detail-post"><button className="public-detail-vote" onClick={openSignIn} aria-label={`Vote for question, ${publicQuestion.votes} votes`}><ThumbsUp size={19}/><b>{publicQuestion.votes}</b></button><div className="public-detail-content"><h2>{publicQuestion.title}</h2><div className="public-detail-body">{publicQuestion.body}</div>{(publicQuestion.course_name || publicQuestion.tags.length > 0) && <div className="public-question-tags">{publicQuestion.course_name && <span>{publicQuestion.course_name}</span>}{publicQuestion.tags.map(tag => <span key={tag}># {tag}</span>)}</div>}<div className="public-detail-footer"><button onClick={openSignIn}>Report post</button><button className="public-discuss-author" onClick={openSignIn}><PublicAvatar name={publicQuestion.author_name} imageUrl={publicQuestion.avatar_url}/><span><b>{publicQuestion.author_name}</b><small>{new Date(publicQuestion.created_at).toLocaleDateString()}</small></span></button></div></div></article>
          <div className="public-detail-answer-heading"><h2>{publicQuestion.answer_count} {publicQuestion.answer_count === 1 ? 'answer' : 'answers'}</h2><label><span className="sr-only">Sort answers</span><select value={answerSort} onChange={event => setAnswerSort(event.target.value as typeof answerSort)}><option value="votes">Most helpful</option><option value="newest">Newest</option></select></label><button className="public-detail-primary" onClick={openSignIn}><Plus size={16}/>Write an answer</button></div>
          {detailError && <p className="public-detail-error" role="alert">{detailError}</p>}
          {!detailAnswers.length && !detailLoading ? <div className="public-detail-empty"><MessageCircle/><b>Be the first to help</b><span>No answers yet. Sign in to share an explanation or example.</span></div> : detailAnswers.map((answer, index) => <article className="public-detail-answer" key={`${index}-${answer.created_at}`}><button className="public-detail-vote" onClick={openSignIn} aria-label={`Vote for answer, ${answer.votes} votes`}><ThumbsUp size={19}/><b>{answer.votes}</b></button><div className="public-detail-content"><div className="public-detail-body">{answer.body}</div><div className="public-detail-footer"><button onClick={openSignIn}>Report post</button><button className="public-discuss-author" onClick={openSignIn}><PublicAvatar name={answer.author_name} imageUrl={answer.avatar_url}/><span><b>{answer.author_name}</b><small>{new Date(answer.created_at).toLocaleDateString()}</small></span></button></div></div></article>)}
          {detailNextOffset !== null && <button className="public-detail-more" disabled={detailLoading} onClick={() => void loadMorePublicAnswers()}>{detailLoading ? 'Loading…' : 'Load more answers'}</button>}
        </>}
      </> : <>
        <header className="public-discuss-heading"><div><span className="public-kicker">LEARN TOGETHER</span><h1>Q&amp;A Discussions</h1><p className="public-view-lead">Ask a question, share what you know, and learn from the community.</p></div></header>
        <form className="public-discuss-search" onSubmit={event => event.preventDefault()}><Search size={19}/><input aria-label="Search discussions" value={discussionSearch} onChange={event => setDiscussionSearch(event.target.value)} placeholder="Search questions and discussions…"/><button type="submit">Search</button></form>
        <div className="public-discuss-toolbar"><label><span className="sr-only">Sort discussions</span><select value={discussionSort} onChange={event => setDiscussionSort(event.target.value as typeof discussionSort)}><option value="trending">Trending</option><option value="newest">Newest</option><option value="unanswered">Unanswered</option><option value="answered">Most answers</option><option value="votes">Most helpful</option></select></label><label><span className="sr-only">Filter by course</span><select value={discussionCourse} onChange={event => setDiscussionCourse(event.target.value)}><option value="">All courses</option>{discussionCourses.map(course => <option key={course}>{course}</option>)}</select></label><button className="public-discuss-refresh" aria-label="Refresh discussions" onClick={() => setDiscussionRefresh(value => value + 1)}><RefreshCw size={17}/></button><button className="public-discuss-ask" onClick={openSignIn}><Plus size={17}/>Ask a question</button></div>
        <div className="public-discuss-topics" role="group" aria-label="Filter by topic"><button className={!discussionTag ? 'is-selected' : ''} onClick={() => setDiscussionTag('')}>All topics</button>{discussionTags.map(tag => <button key={tag} className={discussionTag === tag ? 'is-selected' : ''} onClick={() => setDiscussionTag(tag)}># {tag}</button>)}</div>
        <section className="public-discussions">{visibleQuestions.length ? visibleQuestions.map(item => <article className="public-question" key={item.id}>
          <button className="public-question-title" onClick={() => onNavigate(item.id)}>{item.title}</button>
          {(item.course_name || item.tags.length > 0) && <div className="public-question-tags">{item.course_name && <span>{item.course_name}</span>}{item.tags.map(tag => <span key={tag}># {tag}</span>)}</div>}
          <footer><div className="public-question-actions"><button onClick={openSignIn} aria-label="Vote for this question"><ThumbsUp size={16}/>{item.votes} {item.votes === 1 ? 'vote' : 'votes'}</button><button onClick={() => onNavigate(item.id)}><MessageCircle size={16}/>{item.answer_count} {item.answer_count === 1 ? 'answer' : 'answers'}</button></div><button className="public-discuss-author" onClick={openSignIn}><PublicAvatar name={item.author_name} imageUrl={item.avatar_url}/><span><b>{item.author_name}</b><small>{new Date(item.created_at).toLocaleDateString()}</small></span></button></footer>
        </article>) : <div className="public-empty"><MessageCircle/><b>{discussionSearch || discussionCourse ? 'No matching questions' : 'Community conversations will appear here'}</b><span>{discussionSearch || discussionCourse ? 'Try a different search or course.' : 'Questions from learners will appear here.'}</span></div>}</section>
      </>}
    </main>}
    {authMode && <div className="public-auth-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) dismissAuth() }}><section className="public-auth-modal" role="dialog" aria-modal="true" aria-label={authMode === 'signup' ? 'Create your Cloud Learning account' : 'Sign in to Cloud Learning'}><button className="public-auth-close" type="button" aria-label="Close sign-in" onClick={dismissAuth}><X size={20}/></button><LoginScreen initialMode={authMode} onContinue={onContinue}/></section></div>}
  </div>
}
