import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Zap, FileArchive, GraduationCap, LayoutDashboard, LogOut, Map as MapIcon, MessagesSquare, Plus, RefreshCw, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { api, ApiError, type AccountUser, type ApiRecord, type PaymentPlan } from './api'
import { buildCertificateOnboardingMetadata, isPracticeQuestionReadyForBank, validateLessonQuizQuestions } from './onboardingPayload'
import { safeLessonPreviewDocument } from './safeHtml'
import AdminExamPreview from './AdminExamPreview'
import AdminCoinRewards from './AdminCoinRewards'
import AdminCertificationRoadmaps from './AdminCertificationRoadmaps'
import AdminAccounts from './AdminAccounts'
import { DiscussionModeration } from './Discussions'
import './admin.css'
import './admin-dashboard.css'

type Section = 'dashboard' | 'certifications' | 'roadmaps' | 'courses' | 'blogs' | 'quizzes' | 'exams' | 'rewards' | 'discussions' | 'billing' | 'administrators'
type Data = { providers: ApiRecord[]; paths: ApiRecord[]; topics: ApiRecord[]; journeys: ApiRecord[]; credentials: ApiRecord[]; onboardedCertificates: ApiRecord[]; exams: ApiRecord[]; quizzes: ApiRecord[]; blogs: ApiRecord[] }
type LessonSourceDraft = { topic_id?: string; topic_title: string; title: string; slug: string; file: File | null; duration_minutes: number; summary: string }
type QuizQuestionDraft = { question_id?: string; topic_title: string; quiz_id: string; prompt: string; concept: string; explanation: string; options: string[]; answer: number }
type PracticeQuestionDraft = { question_id?: string; prompt: string; concept: string; domain: string; difficulty: string; question_type: string; options: string[]; answers: number[]; topic_title: string; source_page: string; source_question_number?: number; instructions?: string | null; note?: string | null; explanation?: string | null; content?: ApiRecord; question_html?: string; answer_key?: ApiRecord; answer_key_text?: string; needs_manual_review?: boolean; review_note?: string | null; source_json?: ApiRecord }
type CertificationDraft = { id: string; provider_id: string; journey_step_id: string; name: string; exam_code: string; level: string; area: string; url: string; prerequisite_id: string; path_id: string; learning_topics: LessonSourceDraft[]; quiz_questions: QuizQuestionDraft[]; exam_id: string; question_set_id?: string; practice_version?: number; replace_related_content?: boolean; exam_questions: PracticeQuestionDraft[] }
const blankCredentialForm = () => ({ id: '', provider_id: '', name: '', exam_code: '', level: '', area: '', description: '', url: '', status: 'current' })
const list = (value: any): ApiRecord[] => Array.isArray(value) ? value : Object.values(value ?? {}).find(Array.isArray) as ApiRecord[] ?? []
const idOf = (item: ApiRecord) => String(item.id || item.credential_id || item.path_id || item.topic_id || item.exam_id || item.quiz_id || item.question_id || item.question_set_id || item.blog_id || item.blog_source_id || '')
const titleOf = (item: ApiRecord) => String(item.name ?? item.title ?? item.credential_name ?? item.exam_code ?? item.slug ?? idOf(item))
const pathUpdatePayload = (item: ApiRecord, updates: ApiRecord = {}) => {
  const payload = { ...item, ...updates }
  delete payload.topics
  delete payload.credentials
  delete payload.assets
  delete payload.topics_count
  return payload
}
const slugify = (value: string) => value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const fileFromDataUrl = (dataUrl: string, filename: string) => {
  const [header, encoded] = dataUrl.split(',', 2)
  const mimeType = header.match(/^data:([^;]+)/)?.[1] ?? 'application/octet-stream'
  const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
  return new File([bytes], filename, { type: mimeType })
}
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
const quizMatchesTopic = (quiz: ApiRecord, topicTitle: string, topicId = '') => {
  const topic = quiz.topic ?? {}
  const quizTopicId = String(quiz.topic_id ?? topic.id ?? '')
  const quizTopicTitle = String(quiz.topic_title ?? quiz.topic_name ?? topic.title ?? topic.name ?? '')
  const quizTopicSlug = String(quiz.topic_slug ?? topic.slug ?? '')
  const selected = topicTitle.trim().toLowerCase()
  const selectedSlug = slugify(topicTitle)
  return (!!topicId && quizTopicId === topicId) || (!!selected && (quizTopicTitle.trim().toLowerCase() === selected || quizTopicSlug.toLowerCase() === selectedSlug))
}
const initial: Data = { providers: [], paths: [], topics: [], journeys: [], credentials: [], onboardedCertificates: [], exams: [], quizzes: [], blogs: [] }
const notifyContentUpdated = () => {
  window.dispatchEvent(new Event('cloudpath:content-updated'))
  try { localStorage.setItem('cloudpath:content-updated', String(Date.now())) } catch { /* Same-tab refresh still works when storage is unavailable. */ }
}
const sections: { id: Section; label: string; icon: typeof BookOpen }[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'certifications', label: 'Certifications', icon: GraduationCap },
  { id: 'roadmaps', label: 'Certification roadmaps', icon: MapIcon },
  { id: 'rewards', label: 'XP rewards & vouchers', icon: Zap },
  { id: 'billing', label: 'Subscription pricing', icon: ShieldCheck },
  { id: 'discussions', label: 'Discussion reports', icon: MessagesSquare },
  { id: 'administrators', label: 'Administrators', icon: ShieldCheck },
]

function SubscriptionPricing() {
  const [plans, setPlans] = useState<PaymentPlan[]>([])
  const [values, setValues] = useState<Record<string, string>>({})
  const [busyCode, setBusyCode] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const load = async () => {
    try { const result = await api.paymentPlans(); setPlans(result.plans); setValues(Object.fromEntries(result.plans.map(plan => [plan.code, plan.amount_minor == null ? '' : (plan.amount_minor / 100).toFixed(2)]))); setError('') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load subscription pricing.') }
  }
  useEffect(() => { void load() }, [])
  const save = async (plan: PaymentPlan) => {
    const amount = Number(values[plan.code])
    if (!Number.isFinite(amount) || amount < 1 || amount > 100_000) { setError('Enter a price from ₹1 to ₹100,000.'); return }
    setBusyCode(plan.code); setError(''); setSuccess('')
    try { await api.setSubscriptionPrice(plan.code, Math.round(amount * 100)); await load(); setSuccess(`${plan.name} price saved.`) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save this price.') }
    finally { setBusyCode('') }
  }
  return <><div className="admin-heading"><div><span>BILLING</span><h1>Subscription pricing</h1></div></div><section className="admin-panel"><h2>Premium plans</h2><p>Prices are stored in the database and used by the backend as the checkout source of truth. Enter the customer price in rupees; the server converts it to paise.</p>{error&&<div className="admin-alert error" role="alert">{error}</div>}{success&&<div className="admin-alert success" role="status">{success}</div>}<div className="admin-form">{plans.map(plan=><div key={plan.code} className="admin-form-row"><label>{plan.name} plan · billed every {plan.interval_months===1?'month':'12 months'}<input type="number" min="1" max="100000" step="0.01" value={values[plan.code]??''} onChange={event=>setValues(current=>({...current,[plan.code]:event.target.value}))} placeholder="Price in INR"/></label><button type="button" className="admin-primary" disabled={busyCode===plan.code} onClick={()=>void save(plan)}>{busyCode===plan.code?'Saving…':'Save price'}</button></div>)}</div><p className="admin-note">New prices apply to new checkouts. Existing subscriptions keep their saved billing terms. Checkout remains unavailable until a plan price is set.</p></section></>
}

export default function AdminArea({ user, onLogout, onLearner }: { user: AccountUser; onLogout: () => void; onLearner: () => void }) {
  const [section, setSection] = useState<Section>('dashboard')
  const [certificateView, setCertificateView] = useState<'onboard' | 'manage'>('onboard')
  const [data, setData] = useState<Data>(initial)
  const [busy, setBusy] = useState(false)
  const [adminDataLoaded, setAdminDataLoaded] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [denied, setDenied] = useState(false)
  const [editor, setEditor] = useState('')
  const [json, setJson] = useState('{}')
  const [questionForm, setQuestionForm] = useState({ quiz_id: '', prompt: '', concept: '', explanation: '', options: [{ text: '', is_correct: true }, { text: '', is_correct: false }] as ApiRecord[] })
  const [pdf, setPdf] = useState({ topic_id: '', title: '', slug: '', file: null as File | null })
  const [bank, setBank] = useState({ exam_id: '', title: '', version: '1', questions: '[]' })
  const [quizQuestions, setQuizQuestions] = useState<ApiRecord[]>([])
  const [editingQuestion, setEditingQuestion] = useState('')
  const [workflow, setWorkflow] = useState({ target: '', payload: '[]' })
  const [questionSetId, setQuestionSetId] = useState('')
  const [reviewed, setReviewed] = useState(false)
  const [bankStatus, setBankStatus] = useState('draft')
  const [credentialForm, setCredentialForm] = useState<ApiRecord>(blankCredentialForm)
  const reload = async () => {
    setBusy(true); setError('')
    try {
      const [catalog, providersResponse, pathsResponse, journeys, exams, quizzes, blogs, onboardedCertificates] = await Promise.all([api.catalog().catch(() => ({ providers: [], paths: [] })), api.providers().catch(() => []), api.adminPaths(), api.journeys(), api.exams(), api.quizzes(), api.blogs(), api.onboardedCertificates().catch(() => [])])
      const questionGroups = await Promise.all(list(quizzes).map(async quiz => { const detail = await api.quiz(idOf(quiz)).catch(() => quiz); return list(detail.questions).map(q => ({ ...q, quiz_id: idOf(quiz) })) }))
      setQuizQuestions(questionGroups.flat())
      const providers = list(providersResponse).length ? list(providersResponse) : list(catalog.providers)
      const paths = list(pathsResponse)
      const topics = paths.flatMap(p => list(p.topics).map(t => ({ ...t, path_id: p.id })))
      const providerRows = list(providers).filter(provider => idOf(provider))
      const credentialGroups = await Promise.all(providerRows.map(provider => api.credentials({ provider_id: idOf(provider), limit: 200 }).catch(() => ({ items: [] }))))
      const providerNames = new Map(providerRows.map(provider => [idOf(provider), String(provider.name ?? provider.display_name ?? '')]))
      const credentials = credentialGroups.flatMap(response => list(response).flatMap(group =>
        list(group.items).map(item => ({
          ...item,
          provider_id: group.provider_id,
          provider_name: providerNames.get(String(group.provider_id)) ?? String(group.provider_id ?? ''),
          area: group.area,
          level: group.level,
        })),
      ))
      setData({ providers: providerRows, paths, topics, journeys: list(journeys), credentials, onboardedCertificates: list(onboardedCertificates), exams: list(exams), quizzes: list(quizzes), blogs: list(blogs) })
    } catch (reason) { if (reason instanceof ApiError && reason.status === 403) { setDenied(true); setError('Access denied. Your administrator permissions may have changed.') } else setError(reason instanceof Error ? reason.message : 'Could not load admin data.') }
    finally { setBusy(false); setAdminDataLoaded(true) }
  }
  useEffect(() => { void reload() }, [])
  useEffect(() => { if (!sections.some(item => item.id === section)) setSection('dashboard') }, [section])
  const run = async (work: () => Promise<unknown>, message: string, keepEditor = false, afterSuccess?: () => void) => { setBusy(true); setError(''); setSuccess(''); try { await work(); setSuccess(message); if (!keepEditor) setEditor(''); afterSuccess?.(); await reload(); notifyContentUpdated() } catch (reason) { if (reason instanceof ApiError && reason.status === 403) { setDenied(true); setError('Access denied. Your administrator permissions may have changed.') } else setError(reason instanceof Error ? reason.message : 'The change could not be saved.') } finally { setBusy(false) } }
  const saveCertification = async (credentialId: string | null, metadata: ApiRecord, htmlFiles: { file_part: string; file: File }[], idempotencyKey: string) => {
    setBusy(true); setError(''); setSuccess('')
    try {
      const submission = { ...metadata }
      const certificate = { ...((metadata.certificate ?? {}) as ApiRecord) }
      if (certificate.provider_id === '__new_provider__') {
        const providerName = String(submission.new_provider_name ?? '').trim()
        if (!providerName) throw new Error('Enter a provider or certification organization name.')
        const provider = await api.createProvider(providerName)
        certificate.provider_id = String(provider.id)
        submission.certificate = certificate
        delete submission.new_provider_name
      }
      const response = await api.onboardCertificate(credentialId, submission, htmlFiles, idempotencyKey)
      setSuccess('Certificate published. Its learning path, lessons, topic quizzes, and practice exam are now available to learners.')
      await reload()
      notifyContentUpdated()
      setCredentialForm(blankCredentialForm())
      return response
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 403) { setDenied(true); setError('Access denied. Your administrator permissions may have changed.') }
      else if (reason instanceof ApiError && reason.status === 401) setError('Your session expired. Sign in again to save this certificate.')
      else if (reason instanceof ApiError && reason.status === 409) {
        const details = Object.entries(reason.fieldErrors).map(([field, message]) => `${field}: ${message}`).join(' · ')
        setError(`The certificate was not saved because of a conflict: ${details || reason.message}`)
      }
      else if (reason instanceof ApiError && reason.status === 413) setError('The combined lesson files, embedded images, and metadata exceed the upload limit. Reduce the ZIP or lesson media size and retry.')
      else if (reason instanceof ApiError && reason.status >= 500) setError('The server could not save this certificate. Your submission is safe to retry.')
      else if (reason instanceof ApiError && Object.keys(reason.fieldErrors).length) {
        const details = Object.entries(reason.fieldErrors).map(([field, message]) => `${field}: ${message}`).join(' · ')
        setError(`The certificate was not saved. Please correct: ${details}`)
      }
      else setError(reason instanceof Error ? reason.message : 'The certificate could not be saved.')
      throw reason
    } finally { setBusy(false) }
  }
  const publishLesson = async (topic: ApiRecord) => {
    const topicId = idOf(topic)
    if (!topicId) return
    setBusy(true); setError('')
    try {
      await api.updateTopicStatus(topicId, 'published')
      setSuccess('HTML lesson published for learners.')
      await reload(); notifyContentUpdated()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not publish the lesson.'); throw reason }
    finally { setBusy(false) }
  }
  const editCertificate = async (item: ApiRecord) => {
    const certificateId = idOf(item)
    setBusy(true); setError(''); setSuccess('')
    try {
      const response = await api.certificateOnboarding(certificateId)
      const bundle: ApiRecord = response.result ?? response
      setCredentialForm({ ...(bundle.certificate ?? item), ...bundle, id: certificateId })
      setCertificateView('onboard')
      setSuccess(`Loaded ${titleOf(item)} and its saved learning content for editing.`)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 403) { setDenied(true); setError('Access denied. Your administrator permissions may have changed.') }
      else if (reason instanceof ApiError && (reason.status === 404 || reason.status === 405)) setError('The backend does not yet provide the full certificate editor data endpoint. Ask the backend developer to add GET /api/v1/content/certificates/{credential_id}/onboard.')
      else setError(reason instanceof Error ? reason.message : 'Could not load the certificate and its related content.')
    } finally { setBusy(false) }
  }
  const removeCertificate = async (item: ApiRecord) => {
    if (!window.confirm(`Permanently remove ${titleOf(item)} and its lessons, quizzes, practice questions, learner progress, and course certificates? Learners keep their earned XP. The official certification listing and provider link remain.`)) return
    const certificateId = idOf(item)
    setBusy(true); setError(''); setSuccess('')
    try {
      await api.deleteCertificateOnboarding(certificateId)
      setSuccess('Course content, practice questions, progress, and course certificates were removed. Learners’ earned XP and the official certification listing remain.')
      if (credentialForm.id === certificateId) setCredentialForm({ id: '', provider_id: '', name: '', exam_code: '', level: '', area: '', description: '', url: '', status: 'current' })
      await reload(); notifyContentUpdated()
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 403) { setDenied(true); setError('Access denied. Your administrator permissions may have changed.') }
      else if (reason instanceof ApiError && reason.status === 409) setError(reason.message)
      else if (reason instanceof ApiError && reason.status === 405) setError('The backend has not reloaded the certificate removal route yet. Restart it and try again.')
      else setError(reason instanceof Error ? reason.message : 'Could not remove the certificate and its related content.')
    } finally { setBusy(false) }
  }
  const counts = useMemo(() => [data.credentials.length, data.paths.length, data.topics.length, data.blogs.length, data.quizzes.length, data.exams.length, data.journeys.length], [data])
  const unlinkedPaths = data.paths.filter(path => list(path.credentials).length === 0)
  const providerNameById = new Map(data.providers.map(provider => [idOf(provider), String(provider.name ?? provider.display_name ?? titleOf(provider))]))
  if (denied) return <main className="admin-denied"><ShieldCheck size={40}/><h1>Access denied</h1><p>Your account cannot access the admin area. The backend denied this request.</p><button onClick={onLearner}>Return to learner experience</button></main>
  return <div className="admin-shell">
    <aside className="admin-sidebar"><div className="admin-brand"><span><BookOpen size={19}/></span><b>Cloud Learning</b><small>ADMIN</small></div><div className="admin-nav-label">WORKSPACE</div><nav aria-label="Admin sections">{sections.map(item => <button key={item.id} aria-current={section === item.id ? 'page' : undefined} title={item.label} className={section === item.id ? 'active' : ''} onClick={() => { setSection(item.id); setEditor(''); setError('') }}><item.icon size={17}/><span>{item.label}</span></button>)}</nav><div className="admin-user"><div className="admin-user-identity"><span className="admin-user-avatar">{(user.display_name || user.email || 'A').slice(0, 1).toUpperCase()}</span><span><b>{user.display_name || 'Administrator'}</b><small>{user.email}</small></span></div><button onClick={onLearner}><ArrowLeft size={16}/> Learner view</button><button onClick={() => void onLogout()}><LogOut size={16}/> Log out</button></div></aside>
    <main className="admin-main">
      {!adminDataLoaded && <div className="admin-alert" role="status">Loading certificates and learning content…</div>}
      {error && <div className="admin-alert error" role="alert">{error}</div>}{success && <div className="admin-alert success" role="status">{success}</div>}
      {section === 'administrators' ? <AdminAccounts currentUserId={user.id}/> : section === 'billing' ? <SubscriptionPricing/> : section === 'discussions' ? <DiscussionModeration/> : section === 'rewards' ? <AdminCoinRewards/> : section === 'dashboard' ? <><div className="admin-welcome"><div><span>CONTENT OPERATIONS</span><h1>Admin dashboard</h1><p>Manage Cloud Learning content and authorized practice material.</p></div><button className="admin-welcome-refresh" onClick={() => void reload()} disabled={busy}><RefreshCw size={16}/> Refresh overview</button></div><div className="admin-metrics admin-dashboard-metrics">{['Credential records','Course paths','Path topic links','Blogs','Quizzes','Exam catalogs','Certification roadmaps'].map((label, i) => <article key={label}><span>{label}</span><b>{adminDataLoaded ? counts[i] : '—'}</b></article>)}</div><section className="admin-panel admin-catalog-overview"><div className="admin-catalog-overview-heading"><div><h2>Catalog overview</h2><p>Providers and certification roadmaps currently available in the catalog.</p></div><button type="button" onClick={() => setSection('roadmaps')}>Manage roadmaps <ArrowRight size={15}/></button></div><div className="admin-catalog-overview-grid"><article className="admin-catalog-provider-group"><div className="admin-catalog-group-heading"><b>Certification providers</b><span>{data.providers.length}</span></div>{data.providers.length ? <div className="admin-list">{data.providers.map((provider,index)=><span key={idOf(provider)||index}>{titleOf(provider)}</span>)}</div> : <p>No certification providers are in the catalog yet.</p>}</article><article className="admin-catalog-roadmap-group"><div className="admin-catalog-group-heading"><b>Published roadmaps</b><span>{data.journeys.length}</span></div>{data.journeys.length ? <div className="admin-catalog-roadmap-list">{data.journeys.slice(0,8).map((journey,index)=><div key={idOf(journey)||index}><b>{titleOf(journey)}</b><small>{providerNameById.get(String(journey.provider_id??''))??'Certification provider'} · {journey.area??journey.role??'Certification pathway'}</small></div>)}</div> : <p>No certification roadmaps are available yet.</p>}{data.journeys.length>8&&<button type="button" className="admin-catalog-view-more" onClick={()=>setSection('roadmaps')}>View all {data.journeys.length} roadmaps <ArrowRight size={14}/></button>}</article></div></section></> : section === 'roadmaps' ? <AdminCertificationRoadmaps providers={data.providers} journeys={data.journeys} onChanged={() => void reload()}/> : <>
        <div className={`admin-heading${section === 'certifications' ? ' admin-heading-certifications' : ''}`}><div><span>CONTENT MANAGEMENT</span><h1>{sections.find(item => item.id === section)?.label}</h1></div>{section !== 'certifications' && <button className="admin-primary" onClick={() => { const type = section === 'courses' ? 'path' : section === 'blogs' ? 'blog' : section === 'exams' ? 'exam' : ''; if (type) { setEditor(type); setJson('{}') } }}><Plus size={16}/> New item</button>}</div>
        {section === 'certifications' && <>
          <div className="certificate-manager-tabs" role="tablist" aria-label="Certificate actions">
            <button role="tab" aria-selected={certificateView === 'onboard'} className={certificateView === 'onboard' ? 'active' : ''} onClick={() => setCertificateView('onboard')}>Onboard a certificate</button>
            <button role="tab" aria-selected={certificateView === 'manage'} className={certificateView === 'manage' ? 'active' : ''} onClick={() => { setCertificateView('manage'); setCredentialForm(blankCredentialForm()) }}>Manage onboarded courses <span>{data.onboardedCertificates.length}</span></button>
          </div>
          {certificateView === 'onboard' && <CertificationOnboardForm key={credentialForm.id || 'new'} initial={credentialForm} data={data} busy={busy} onSave={saveCertification} onPublishLesson={publishLesson} onCancelEdit={() => setCredentialForm(blankCredentialForm())}/>}
          {certificateView === 'manage' && <><section className="admin-panel certificate-manager"><div><h2>Manage onboarded courses</h2><p>Uploaded courses appear here. Previously removed packages with remaining content are marked for cleanup. The provider credential catalog is managed separately.</p></div>{data.onboardedCertificates.length ? <div className="admin-records">{data.onboardedCertificates.map((item, index) => <article key={idOf(item) || index}><div><b>{titleOf(item)}</b><small>{item.code ?? item.exam_code ?? item.provider_name ?? item.status ?? ''}{item.cleanup_pending ? ' · Cleanup required' : ''}</small></div>{!item.cleanup_pending && <button disabled={busy} onClick={() => void editCertificate(item)}>Edit all content</button>}<button className="danger" disabled={busy} onClick={() => void removeCertificate(item)}>{item.cleanup_pending ? 'Remove leftover data' : 'Remove course'}</button></article>)}</div> : <p className="admin-empty">No courses have been onboarded yet.</p>}</section>{unlinkedPaths.length > 0 && <section className="admin-panel certificate-manager"><div><h2>Learning paths without a linked certificate</h2><p>These path records exist in the database but have no certificate link, so they are hidden from learners.</p></div><div className="admin-records">{unlinkedPaths.map((path, index) => <article key={idOf(path) || index}><div><b>{titleOf(path)}</b><small>{providerNameById.get(String(path.provider_id ?? '')) ?? String(path.provider_id ?? '')} · {path.is_published ? 'Published but hidden until linked' : 'Unpublished'} · {list(path.topics).length} topics</small></div><button disabled={busy} onClick={() => { setEditor('path-edit'); setJson(JSON.stringify(path, null, 2)); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Edit path content</button>{path.is_published && <button className="danger" disabled={busy} onClick={() => void run(() => api.updatePath(idOf(path), pathUpdatePayload(path, { is_published: false })), 'Unlinked path unpublished from learners.')}>Unpublish</button>}</article>)}</div></section>}</>}
        </>}
        {section === 'courses' && <><RecordList title="Course paths" rows={data.paths} onDelete={item=>window.confirm('Remove this path? This action may affect learner content.')&&void run(()=>api.deletePath(idOf(item)),'Path removed.')} onEdit={item=>{setEditor('path-edit');setJson(JSON.stringify(item,null,2))}}/><RecordList title="Topics" rows={data.topics} onDelete={item=>window.confirm('Remove this topic?')&&void run(()=>api.deleteTopic(idOf(item)),'Topic removed.')} onEdit={item=>{setEditor('topic-edit');setJson(JSON.stringify(item,null,2))}}/><div className="admin-panel"><h2>Set ordered topics for a path</h2><p>Provide the ordered topic entries expected by the content API.</p><form className="admin-form" onSubmit={e=>{e.preventDefault();try{const values=JSON.parse(workflow.payload);if(!Array.isArray(values))throw new Error('Topics must be an array.');void run(()=>api.setPathTopics(workflow.target,values),'Path topic order saved.')}catch(reason){setError(reason instanceof Error?reason.message:'Invalid topic list.')}}}><label>Path<select required value={workflow.target} onChange={e=>setWorkflow({...workflow,target:e.target.value})}><option value="">Choose path</option>{data.paths.map((x,i)=><option key={idOf(x)||i} value={idOf(x)}>{titleOf(x)}</option>)}</select></label><label>Ordered topics JSON<textarea required rows={5} value={workflow.payload} onChange={e=>setWorkflow({...workflow,payload:e.target.value})}/></label><button disabled={busy}>Save topic order</button></form><h2>Link credentials to a path</h2><form className="admin-form" onSubmit={e=>{e.preventDefault();try{const values=JSON.parse(workflow.payload);if(!Array.isArray(values))throw new Error('Credentials must be an array.');void run(()=>api.linkPathCredentials(workflow.target,values),'Path credentials linked.')}catch(reason){setError(reason instanceof Error?reason.message:'Invalid credential list.')}}}><label>Path<select required value={workflow.target} onChange={e=>setWorkflow({...workflow,target:e.target.value})}><option value="">Choose path</option>{data.paths.map((x,i)=><option key={idOf(x)||i} value={idOf(x)}>{titleOf(x)}</option>)}</select></label><label>Credentials JSON<textarea required rows={4} value={workflow.payload} onChange={e=>setWorkflow({...workflow,payload:e.target.value})}/></label><button disabled={busy}>Link credentials</button></form></div></>}
        {section === 'blogs' && <><RecordList title="Blogs" rows={data.blogs} onDelete={item=>window.confirm('Delete this blog?')&&void run(()=>api.deleteBlog(idOf(item)),'Blog deleted.')} onEdit={item=>{setEditor('blog-edit');setJson(JSON.stringify(item,null,2))}}/><div className="admin-panel"><h2>Upload PDF source</h2><p>PDF text is extracted into PostgreSQL. The original PDF is not retained. The extracted text creates a draft blog source; publish that blog before using it for quiz generation.</p><form className="admin-form" onSubmit={e=>{e.preventDefault(); if(!pdf.file)return; void run(()=>api.uploadPdfSource(pdf.topic_id,pdf.title,pdf.slug,pdf.file!), 'PDF text saved as a draft blog source.')}}><label>Topic<select required value={pdf.topic_id} onChange={e=>setPdf({...pdf,topic_id:e.target.value})}><option value="">Choose topic</option>{data.topics.map((x,i)=><option key={idOf(x)||i} value={idOf(x)}>{titleOf(x)}</option>)}</select></label><label>Title<input required value={pdf.title} onChange={e=>setPdf({...pdf,title:e.target.value})}/></label><label>Slug<input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={pdf.slug} onChange={e=>setPdf({...pdf,slug:e.target.value})}/></label><label>PDF<input required type="file" accept="application/pdf,.pdf" onChange={e=>setPdf({...pdf,file:e.target.files?.[0]??null})}/></label><button disabled={busy}>Upload PDF source</button></form></div></>}
        {section === 'quizzes' && <><RecordList title="Published and draft quizzes" rows={data.quizzes}/><RecordList title="Lesson questions" rows={quizQuestions} onEdit={item=>{setEditingQuestion(idOf(item));const opts=list(item.options).map((o:any)=>({ ...o, text:o.text??o.label??'', is_correct:!!(o.is_correct??o.correct) }));setQuestionForm({quiz_id:String(item.quiz_id??''),prompt:String(item.prompt??''),concept:String(item.concept??''),explanation:String(item.explanation??''),options:opts.length?opts:[{text:'',is_correct:true},{text:'',is_correct:false}]})}} onDelete={item=>window.confirm('Delete this question?')&&void run(()=>api.deleteQuestion(idOf(item)),'Question deleted.')}/><div className="admin-panel"><h2>{editingQuestion?'Edit lesson question':'Add lesson question'}</h2><form className="admin-form" onSubmit={e=>{e.preventDefault(); const options=questionForm.options; if(options.length<2||options.some(o=>!String(o.text??'').trim())||options.filter(o=>o.is_correct).length!==1){setError('Add at least two non-empty options and mark exactly one as correct.');return} void run(()=>editingQuestion?api.updateQuestion(editingQuestion,{prompt:questionForm.prompt,concept:questionForm.concept,explanation:questionForm.explanation,options}):api.addQuizQuestion(questionForm.quiz_id,{prompt:questionForm.prompt,concept:questionForm.concept,explanation:questionForm.explanation,options}), editingQuestion?'Question updated.':'Question added.');setEditingQuestion('') }}><label>Quiz<select required value={questionForm.quiz_id} onChange={e=>setQuestionForm({...questionForm,quiz_id:e.target.value})}><option value="">Choose quiz</option>{data.quizzes.map((x,i)=><option key={idOf(x)||i} value={idOf(x)}>{titleOf(x)}</option>)}</select></label><label>Prompt<textarea required value={questionForm.prompt} onChange={e=>setQuestionForm({...questionForm,prompt:e.target.value})}/></label><label>Concept<input required value={questionForm.concept} onChange={e=>setQuestionForm({...questionForm,concept:e.target.value})}/></label><label>Explanation<textarea required value={questionForm.explanation} onChange={e=>setQuestionForm({...questionForm,explanation:e.target.value})}/></label>{questionForm.options.map((o,i)=><div className="admin-option" key={i}><input required placeholder={`Option ${i+1}`} value={o.text} onChange={e=>setQuestionForm({...questionForm,options:questionForm.options.map((x,j)=>j===i?{...x,text:e.target.value}:x)})}/><label><input type="radio" name="correct" checked={!!o.is_correct} onChange={()=>setQuestionForm({...questionForm,options:questionForm.options.map((x,j)=>({...x,is_correct:j===i}))})}/> Correct</label>{questionForm.options.length>2&&<button type="button" onClick={()=>setQuestionForm({...questionForm,options:questionForm.options.filter((_,j)=>j!==i)})}>Remove</button>}</div>)}<button type="button" onClick={()=>setQuestionForm({...questionForm,options:[...questionForm.options,{text:'',is_correct:false}]})}>Add option</button><button disabled={busy}>{editingQuestion?'Save question':'Add question'}</button>{editingQuestion&&<button type="button" onClick={()=>setEditingQuestion('')}>Cancel edit</button>}</form><p className="admin-note">If editing or deleting is blocked because learner attempts reference a question, the API error appears here.</p></div></>}
        {section === 'exams' && <><RecordList title="Exam catalog" rows={data.exams} onEdit={item=>{setEditor('exam-edit');setJson(JSON.stringify(item,null,2))}}/><div className="admin-panel"><h2>Create versioned draft bank</h2><p>Use authorized practice content only. Only published banks are available to learners. Banks move through draft, reviewed, published, and archived states.</p><form className="admin-form" onSubmit={e=>{e.preventDefault();try{const questions=JSON.parse(bank.questions);if(!Array.isArray(questions))throw new Error('Questions must be a JSON array.');void run(async()=>{const created=await api.createQuestionSet(bank.exam_id,{title:bank.title,version:Number(bank.version),questions});setQuestionSetId(idOf(created)||String(created.question_set_id??''));setBankStatus('draft');setReviewed(false);return created},'Versioned question bank created as a draft.')}catch(err){setError(err instanceof Error?err.message:'Invalid question data.')}}}><label>Exam<select required value={bank.exam_id} onChange={e=>setBank({...bank,exam_id:e.target.value})}><option value="">Choose exam</option>{data.exams.map((x,i)=><option key={idOf(x)||i} value={idOf(x)}>{titleOf(x)}</option>)}</select></label><label>Draft title<input required value={bank.title} onChange={e=>setBank({...bank,title:e.target.value})}/></label><label>Version<input required type="number" min="1" value={bank.version} onChange={e=>setBank({...bank,version:e.target.value})}/></label><label>Structured questions JSON<textarea required rows={10} value={bank.questions} onChange={e=>setBank({...bank,questions:e.target.value})}/></label><small>Each question should include options, answer key, difficulty, concept, and optional topic/source page details.</small><button disabled={busy}>Create draft bank</button></form>{questionSetId&&<div className="admin-review"><b>Current bank: {reviewed&&bankStatus==='draft'?'Reviewed':bankStatus[0].toUpperCase()+bankStatus.slice(1)}</b><code>{questionSetId}</code><label><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> I reviewed this bank and confirmed the content is authorized and accurate.</label><button disabled={busy||!reviewed||bankStatus!=='draft'} onClick={()=>void run(async()=>{await api.updateQuestionSetStatus(questionSetId,'published');setBankStatus('published')},'Question bank published. It is now available to learners.')}>Publish reviewed bank</button>{bankStatus==='published'&&<button className="admin-archive" disabled={busy} onClick={()=>void run(async()=>{await api.updateQuestionSetStatus(questionSetId,'archived');setBankStatus('archived')},'Question bank archived and removed from learner availability.')}>Archive bank</button>}<p className="admin-note">Only published banks are learner accessible. Draft and reviewed banks remain unavailable to learners.</p></div>}</div></>}
        {editor && editor !== 'credential' && <div className="admin-panel admin-editor"><h2>{editor.endsWith('edit')?'Update':'Create'} {editor.replace('-edit','')}</h2><p>Enter a JSON object using the request fields defined by the backend OpenAPI schema.</p><form onSubmit={e=>{e.preventDefault();try{const body=JSON.parse(json),kind=editor.replace('-edit','');if(!body||typeof body!=='object'||Array.isArray(body))throw new Error('Enter a JSON object.');void run(()=>{if(editor==='credential-edit')return api.updateCredential(idOf(JSON.parse(json)),body);if(editor==='path-edit'){const pathBody=pathUpdatePayload(body);return api.updatePath(idOf(pathBody),pathBody)};if(editor==='topic-edit')return api.updateTopic(idOf(JSON.parse(json)),body);if(editor==='blog-edit')return api.updateBlog(idOf(JSON.parse(json)),body);if(editor==='exam-edit')return api.updateExam(idOf(JSON.parse(json)),body);return kind==='credential'?api.createCredential(body):kind==='path'?api.createPath(body):kind==='topic'?api.createTopic(body):kind==='blog'?api.createBlog(body):api.createExam(body)},'Changes saved.')}catch(reason){setError(reason instanceof Error?reason.message:'Invalid JSON.')}}}><textarea rows={12} required value={json} onChange={e=>setJson(e.target.value)}/><div><button disabled={busy}>Save</button><button type="button" onClick={()=>setEditor('')}>Cancel</button></div></form></div>}

      </>}
    </main>
  </div>
}
function RecordList({title,rows,onDelete,onEdit}:{title:string;rows:ApiRecord[];onDelete?:(item:ApiRecord)=>void;onEdit?:(item:ApiRecord)=>void}){return <section className="admin-panel"><h2>{title} <small>{rows.length}</small></h2>{rows.length?<div className="admin-records">{rows.map((item,i)=><article key={idOf(item)||i}><div><b>{titleOf(item)}</b><small>{item.status??item.provider_name??item.provider??item.slug??idOf(item)}</small></div>{onEdit&&<button onClick={()=>onEdit(item)}>Edit</button>}{onDelete&&<button className="danger" onClick={()=>onDelete(item)}>Remove</button>}</article>)}</div>:<p className="admin-empty">No items found in the public catalog.</p>}</section>}

type CertFormProps = { initial: ApiRecord; data: Data; busy: boolean; onSave: (credentialId: string | null, metadata: ApiRecord, htmlFiles: { file_part: string; file: File }[], idempotencyKey: string) => Promise<ApiRecord>; onPublishLesson: (topic: ApiRecord) => Promise<void>; onCancelEdit: () => void }
const blankLesson = (): LessonSourceDraft => ({ topic_title: '', title: '', slug: '', file: null, duration_minutes: 10, summary: '' })
const blankQuiz = (): QuizQuestionDraft => ({ topic_title: '', quiz_id: '', prompt: '', concept: '', explanation: '', options: ['', '', '', ''], answer: 0 })
const blankPractice = (): PracticeQuestionDraft => ({ prompt: '', concept: '', domain: '', difficulty: 'medium', question_type: 'single_choice', options: ['', '', '', ''], answers: [0], topic_title: '', source_page: '' })
const optionRows = (value: any): ApiRecord[] => Array.isArray(value) ? value.map((option: any) => typeof option === 'string' ? { text: option } : option) : []
const answerIndex = (options: ApiRecord[], answer: any) => {
  const values: any[] = Array.isArray(answer) ? answer
    : answer && typeof answer === 'object'
      ? Array.isArray(answer.option_ids) ? answer.option_ids : answer.option_id ? [answer.option_id] : []
      : answer === undefined || answer === null ? [] : [answer]
  if (!values.length) return options.flatMap((option, index) => option.is_correct ?? option.correct ? [index] : [])
  return values.map((value: any) => typeof value === 'number' ? value : options.findIndex((option: ApiRecord, index: number) =>
    option.id === value || option.choice_label === value || option.label === value || option.text === value || String.fromCharCode(65 + index) === value
  )).filter((index: number) => index >= 0)
}
const validateExamJson = (entries: unknown[]): string[] => {
  const errors: string[] = []
  const idsSeen = new Set<string>()
  const allowed = new Set(['single_choice', 'multiple_select', 'yes_no_statements', 'drag_drop_match', 'dropdown_completion', 'image_choice', 'hotspot'])
  const add = (n: number, field: string, message: string) => errors.push(`Question ${n} · ${field}: ${message}`)
  entries.forEach((value, index) => {
    const n = Number((value as ApiRecord | null)?.source_question_number) || index + 1
    if (!value || typeof value !== 'object' || Array.isArray(value)) { add(n, 'question', 'must be a JSON object.'); return }
    const q = value as ApiRecord
    const type = String(q.type ?? '')
    if (q.question_html !== undefined) add(n, 'question_html', 'is not supported for uploaded JSON. Put readable question text in prompt and use structured content fields.')
    if (!String(q.id ?? '').trim()) add(n, 'id', 'is required.')
    else if (idsSeen.has(String(q.id))) add(n, 'id', 'must be unique across the question file.')
    else idsSeen.add(String(q.id))
    if (!Number.isInteger(q.source_question_number) || q.source_question_number < 1) add(n, 'source_question_number', 'must be a positive integer.')
    if (!allowed.has(type)) add(n, 'type', `must be one of ${Array.from(allowed).join(', ')}.`)
    for (const field of ['prompt', 'concept']) if (typeof q[field] !== 'string' || !q[field].trim()) add(n, field, 'must be a non-empty string.')
    if (!['easy', 'medium', 'hard'].includes(String(q.difficulty))) add(n, 'difficulty', 'must be easy, medium, or hard.')
    if (q.source_page !== null && q.source_page !== undefined && (!Number.isInteger(q.source_page) || q.source_page < 1)) add(n, 'source_page', 'must be a positive integer or null.')
    for (const field of ['instructions', 'note', 'review_note']) if (q[field] !== undefined && q[field] !== null && typeof q[field] !== 'string') add(n, field, 'must be a string or null.')
    if (q.case_study !== undefined && q.case_study !== null && typeof q.case_study !== 'string' && (typeof q.case_study !== 'object' || Array.isArray(q.case_study))) add(n, 'case_study', 'must be an object, string, or null.')
    if (!q.content || typeof q.content !== 'object' || Array.isArray(q.content)) add(n, 'content', 'must be an object.')
    const content = q.content && typeof q.content === 'object' && !Array.isArray(q.content) ? q.content as ApiRecord : {}
    if (content.question_html !== undefined) add(n, 'content.question_html', 'is not supported for uploaded JSON. Put readable question text in prompt and use structured content fields.')
    if (q.needs_manual_review !== undefined && typeof q.needs_manual_review !== 'boolean') add(n, 'needs_manual_review', 'must be true or false.')
    if (type === 'hotspot') {
      const hasVisual = Boolean(content.image && Array.isArray(content.hotspots) && content.hotspots.length)
      const hasTextInteraction = Boolean((Array.isArray(content.statements) && content.statements.length > 0) || typeof content.sentence_completion === 'string')
      if (!hasVisual && !hasTextInteraction) {
        q.needs_manual_review = true
        q.review_note = String(q.review_note ?? 'Hotspot visual data is incomplete. Add content.image and content.hotspots, or complete the structured statement/blank data.')
      }
    }
    if (q.needs_manual_review === true) return
    let key = q.answer_key
    if (!key || typeof key !== 'object' || Array.isArray(key)) {
      if (q.needs_manual_review !== true) add(n, 'answer_key', 'must be an object; use needs_manual_review for incomplete source questions.')
      key = {}
    }
    const answerKey = key as ApiRecord
    const options = Array.isArray(q.options) ? q.options : []
    if (['single_choice', 'multiple_select', 'image_choice'].includes(type)) {
      if (options.length < 2) add(n, 'options', 'must contain at least two choices.')
      const optionIds = options.map((option: any) => String(option?.id ?? ''))
      if (options.some((option: any) => !option || typeof option !== 'object' || !String(option.id ?? '').trim() || !String(option.text ?? '').trim())) add(n, 'options', 'each choice needs a unique id and non-empty text.')
      if (new Set(optionIds).size !== optionIds.length) add(n, 'options', 'choice IDs must be unique.')
      const keys = answerKey.option_ids
      if (!Array.isArray(keys) || !keys.length || keys.some((id: unknown) => !optionIds.includes(String(id)))) add(n, 'answer_key.option_ids', 'must list valid option IDs.')
      else if (new Set(keys.map(String)).size !== keys.length) add(n, 'answer_key.option_ids', 'must not contain duplicate IDs.')
      else if (type !== 'multiple_select' && keys.length !== 1) add(n, 'answer_key.option_ids', 'must contain exactly one ID for this question type.')
      if (type === 'image_choice' && !content.image) add(n, 'content.image', 'is required for image_choice.')
    }
    if (type === 'yes_no_statements') {
      const statements = Array.isArray(content.statements) ? content.statements : []
      const ids = statements.map((row: any) => String(row?.id ?? ''))
      if (!statements.length || statements.some((row: any) => !String(row?.id ?? '').trim() || !String(row?.text ?? '').trim()) || new Set(ids).size !== ids.length) add(n, 'content.statements', 'needs unique IDs and non-empty statement text.')
      const responses = answerKey.responses
      if (!responses || typeof responses !== 'object' || Array.isArray(responses) || ids.length !== Object.keys(responses).length || ids.some(id => !['yes', 'no'].includes(String((responses as ApiRecord)[id] ?? '').toLowerCase()))) add(n, 'answer_key.responses', 'must contain Yes/No for every statement ID.')
    }
    if (type === 'drag_drop_match') {
      const draggables = Array.isArray(content.draggables) ? content.draggables : []
      const targets = Array.isArray(content.targets) ? content.targets : []
      const draggableIds = draggables.map((row: any) => String(row?.id ?? ''))
      const targetIds = targets.map((row: any) => String(row?.id ?? ''))
      if (!draggables.length || draggables.some((row: any) => !String(row?.id ?? '').trim() || !String(row?.text ?? '').trim()) || new Set(draggableIds).size !== draggableIds.length) add(n, 'content.draggables', 'needs unique IDs and non-empty text.')
      if (!targets.length || targets.some((row: any) => !String(row?.id ?? '').trim() || !String(row?.text ?? '').trim()) || new Set(targetIds).size !== targetIds.length) add(n, 'content.targets', 'needs unique IDs and non-empty text.')
      const matches = answerKey.matches
      if (!matches || typeof matches !== 'object' || Array.isArray(matches) || targetIds.length !== Object.keys(matches).length || targetIds.some(id => !draggableIds.includes(String((matches as ApiRecord)[id] ?? '')))) add(n, 'answer_key.matches', 'must map every target ID to a draggable ID.')
    }
    if (type === 'dropdown_completion') {
      const blanks = Array.isArray(content.blanks) ? content.blanks : []
      const ids = blanks.map((row: any) => String(row?.id ?? ''))
      if (!blanks.length || blanks.some((row: any) => !String(row?.id ?? '').trim() || !Array.isArray(row.options) || row.options.length < 2 || row.options.some((option: any) => !String(option?.id ?? '').trim() || !String(option?.text ?? '').trim())) || new Set(ids).size !== ids.length) add(n, 'content.blanks', 'each blank needs a unique ID and at least two choices with IDs and text.')
      const responses = answerKey.responses
      if (!responses || typeof responses !== 'object' || Array.isArray(responses) || ids.length !== Object.keys(responses).length || blanks.some((row: any) => !row.options?.some((option: any) => option.id === (responses as ApiRecord)?.[row.id]))) add(n, 'answer_key.responses', 'must select one valid option ID for every blank.')
      for (const blank of blanks) if (!String(q.prompt ?? '').includes(`{${blank.id}}`)) add(n, 'prompt', `must include the {${blank.id}} placeholder.`)
    }
  })
  return errors
}
const toLessonDraft = (item: ApiRecord): LessonSourceDraft => {
  const html = String(item.content_html ?? item.lesson_html ?? '')
  return { topic_id: String(item.topic_id ?? item.id ?? ''), topic_title: String(item.topic_title ?? item.title ?? ''), title: String(item.source_title ?? item.lesson_title ?? item.title ?? ''), slug: String(item.slug ?? ''), file: html ? new File([html], `${String(item.slug ?? 'lesson')}.html`, { type: 'text/html' }) : null, duration_minutes: Number(item.duration_minutes ?? 10), summary: String(item.summary ?? '') }
}
const toQuizDraft = (item: ApiRecord): QuizQuestionDraft => {
  const options = optionRows(item.options)
  const correct = options.findIndex(option => Boolean(option.is_correct ?? option.correct))
  return { question_id: String(item.question_id ?? item.id ?? '') || undefined, topic_title: String(item.topic_title ?? item.topic?.title ?? ''), quiz_id: String(item.quiz_id ?? ''), prompt: String(item.prompt ?? ''), concept: String(item.concept ?? ''), explanation: String(item.explanation ?? ''), options: options.map(option => String(option.text ?? option.label ?? '')), answer: correct >= 0 ? correct : 0 }
}
const toPracticeDraft = (item: ApiRecord): PracticeQuestionDraft => {
  const content = { ...((item.content ?? {}) as ApiRecord) }
  if (item.case_study && !content.case_study) content.case_study = item.case_study
  if (content.required_selections === undefined && Number.isInteger(content.selection_count)) content.required_selections = content.selection_count
  let questionType = String(item.question_type ?? item.type ?? 'single_choice').toLowerCase().replace(/[ -]/g, '_')
  if (['matching', 'match'].includes(questionType)) { questionType = 'drag_drop_match'; content.answer_mode = 'dropdown' }
  else if (questionType === 'drag_and_drop') questionType = 'drag_drop_match'
  else if (questionType === 'dropdown_completion') { questionType = 'dropdown'; content.inline_prompt = true }
  if (questionType === 'multiple_choice') questionType = 'multiple_select'
  if (questionType === 'drag_drop_match') {
    if (content.draggables && !content.items) content.items = content.draggables
    if (content.targets && !content.answer_areas) content.answer_areas = content.targets
  }
  if (questionType === 'dropdown' && content.blanks && !content.responses) content.responses = content.blanks
  if (questionType === 'drag_drop_match' && content.targets && !content.answer_areas) content.answer_areas = content.targets
  const sourceOptions = optionRows(item.options ?? content.options)
  let answerKey = item.answer_key && typeof item.answer_key === 'object' && !Array.isArray(item.answer_key) ? { ...(item.answer_key as ApiRecord) } : item.answer_key
  if (questionType === 'drag_drop_match' && answerKey && typeof answerKey === 'object' && !Array.isArray(answerKey)) {
    const key = answerKey as ApiRecord
    if (!key.responses && key.matches) answerKey = { ...key, responses: key.matches }
  }
  const answers = answerIndex(sourceOptions, answerKey ?? item.correct_answers ?? item.correct_option_index)
  const interactiveTypes = ['yes_no_statements', 'dropdown', 'hotspot', 'drag_drop_match', 'drag_drop_workflow']
  const htmlAnswer = answerKey && typeof answerKey === 'object' && !Array.isArray(answerKey) ? answerKey as ApiRecord : undefined
  return {
    question_id: isUuid(String(item.question_id ?? item.id ?? '')) ? String(item.question_id ?? item.id) : undefined,
    prompt: String(item.prompt ?? ''), concept: String(item.concept ?? 'General'), domain: String(item.domain ?? ''), difficulty: String(item.difficulty ?? 'medium'),
    question_type: questionType, options: sourceOptions.map(option => String(option.label ?? option.text ?? '')),
    answers: answers.length ? answers : [0], topic_title: '', source_page: String(item.source_page ?? ''),
    source_question_number: Number(item.source_question_number ?? 0) || undefined,
    instructions: item.instructions ?? null, note: item.note ?? null, explanation: item.explanation ?? null,
    content, question_html: typeof item.question_html === 'string' ? item.question_html : undefined,
    answer_key: htmlAnswer,
    answer_key_text: htmlAnswer && (typeof item.question_html === 'string' || interactiveTypes.includes(questionType)) ? JSON.stringify(htmlAnswer, null, 2) : undefined,
    needs_manual_review: item.needs_manual_review === true,
    review_note: typeof item.review_note === 'string' ? item.review_note : null,
    source_json: item as ApiRecord,
  }
}
function CertificationOnboardForm({ initial, data, busy, onSave, onPublishLesson, onCancelEdit }: CertFormProps) {
  const makeDraft = (): CertificationDraft => {
    const topics = list(initial.learning_topics ?? initial.topics)
    const questions = list(initial.quiz_questions ?? initial.lesson_questions)
    const bank = (initial.practice_bank?.question_set ?? initial.practice_bank ?? initial.question_set ?? {}) as ApiRecord
    const practiceQuestions = list(bank.questions ?? initial.practice_questions)
    return { id: String(initial.id ?? initial.credential_id ?? ''), provider_id: String(initial.provider_id ?? ''), journey_step_id: String(initial.journey_step_id ?? ''), name: String(initial.name ?? initial.credential_name ?? ''), exam_code: String(initial.code ?? initial.exam_code ?? ''), level: String(initial.level ?? ''), area: String(initial.area ?? ''), url: String(initial.url ?? ''), prerequisite_id: String(initial.prerequisite_credential_id ?? initial.prerequisite_id ?? ''), path_id: String(initial.course_path_id ?? initial.path_id ?? ''), learning_topics: topics.map(toLessonDraft), quiz_questions: questions.map(toQuizDraft), exam_id: String(bank.exam_id ?? initial.exam_id ?? ''), question_set_id: String(bank.question_set_id ?? bank.id ?? '') || undefined, practice_version: Number(bank.version ?? 1), exam_questions: practiceQuestions.map(toPracticeDraft) }
  }
  const [draft, setDraft] = useState<CertificationDraft>(makeDraft)
  const [zipRoadmapProviderId, setZipRoadmapProviderId] = useState(String(initial.provider_id ?? ''))
  const [zipCertificationId, setZipCertificationId] = useState(String(initial.id ?? initial.credential_id ?? ''))
  const [onboardMode, setOnboardMode] = useState<'zip' | 'manual'>(initial.id ? 'manual' : 'zip')
  const [newProviderName, setNewProviderName] = useState('')
  const [zipImporting, setZipImporting] = useState(false)
  const [saveResult, setSaveResult] = useState<ApiRecord | null>(null)
  const [coverImagePreview, setCoverImagePreview] = useState<{ url: string; alt: string } | null>(null)
  const [stagedSubmission, setStagedSubmission] = useState<{ source: 'zip' | 'manual'; metadata: ApiRecord; htmlFiles: { file_part: string; file: File }[]; idempotencyKey: string } | null>(null)
  const [lessonPreview, setLessonPreview] = useState<ApiRecord[]>([])
  const [formError, setFormError] = useState('')
  const [zipReviewWarning, setZipReviewWarning] = useState('')
  const [zipReviewDetails, setZipReviewDetails] = useState<string[]>([])
  const [practiceImportErrors, setPracticeImportErrors] = useState<string[]>([])
  const [zipReviewQuestions, setZipReviewQuestions] = useState<ApiRecord[]>([])
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [publishedLessonIds, setPublishedLessonIds] = useState<string[]>([])
  const retryKey = useRef<{ fingerprint: string; key: string } | null>(null)
  const previewRef = useRef<HTMLElement | null>(null)
  const roadmapSteps = useMemo(() => data.journeys.flatMap(journey => list(journey.steps).map((step): ApiRecord => ({
    ...step,
    journey_id: idOf(journey),
    journey_title: String(journey.title ?? journey.name ?? idOf(journey)),
    provider_id: String(journey.provider_id ?? ''),
  }))), [data.journeys])
  const normalizeCertification = (value: unknown) => String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const certificationProviders = data.providers.filter(provider => data.credentials.some(item => String(item.provider_id ?? '') === idOf(provider)) || roadmapSteps.some(step => step.provider_id === idOf(provider)))
  const providerCertifications = useMemo(() => {
    const unique = new Map<string, ApiRecord>()
    data.credentials.filter(item => String(item.provider_id ?? '') === zipRoadmapProviderId).forEach(item => {
      const identity = normalizeCertification(item.code ?? item.exam_code ?? item.name ?? item.credential_name)
      if (!identity) return
      const key = `cert:${identity}`
      unique.set(key, { ...item, selection_key: idOf(item), credential_id: idOf(item) })
    })
    roadmapSteps.filter(step => step.provider_id === zipRoadmapProviderId).forEach(step => {
      const identity = normalizeCertification(step.exam) || normalizeCertification(step.name)
      if (!identity) return
      const key = `cert:${identity}`
      const existing = unique.get(key)
      if (existing) {
        if (!existing.journey_step_id) unique.set(key, { ...existing, journey_step_id: String(step.id ?? '') })
      } else {
        unique.set(key, {
          ...step,
          selection_key: `roadmap:${String(step.id ?? identity)}`,
          credential_id: '',
          journey_step_id: String(step.id ?? ''),
          code: String(step.exam ?? ''),
          is_catalog_credential: false,
        })
      }
    })
    return [...unique.values()]
  }, [data.credentials, roadmapSteps, zipRoadmapProviderId])
  const selectedZipCredential = providerCertifications.find(item => String(item.selection_key ?? item.id ?? '') === zipCertificationId)
  const selectedRoadmapStep = selectedZipCredential ? roadmapSteps.find(step => String(step.id ?? '') === String(selectedZipCredential.journey_step_id ?? '') && step.provider_id === zipRoadmapProviderId) ?? roadmapSteps.find(step => {
    if (step.provider_id !== zipRoadmapProviderId) return false
    const codeMatches = normalizeCertification(step.exam) && normalizeCertification(step.exam) === normalizeCertification(selectedZipCredential.code ?? selectedZipCredential.exam_code)
    return codeMatches || normalizeCertification(step.name) === normalizeCertification(selectedZipCredential.name ?? selectedZipCredential.credential_name)
  }) : undefined
  useEffect(() => { if (stagedSubmission) previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, [stagedSubmission])
  const update = (key: keyof CertificationDraft, value: any) => { retryKey.current = null; setFieldErrors({}); setSaveResult(null); setStagedSubmission(null); setLessonPreview([]); setDraft(current => ({ ...current, [key]: value })) }
  const fieldError = (...keys: string[]) => keys.map(key => fieldErrors[key]).find(Boolean)
  const addPractice = () => update('exam_questions', [...draft.exam_questions, blankPractice()])
  const loadQuizJson = async (file?: File) => {
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text())
      const entries = Array.isArray(parsed) ? parsed : parsed.questions
      if (!Array.isArray(entries)) throw new Error('The file needs a questions array.')
      const imported = entries.map((question: any) => {
        const topic = data.topics.find(item => idOf(item) === String(question.topic_id ?? '') || titleOf(item).toLowerCase() === String(question.topic_title ?? '').toLowerCase() || String(item.slug ?? '').toLowerCase() === String(question.topic_slug ?? '').toLowerCase())
        const sourceOptions = Array.isArray(question.options) ? question.options : []
        const answerValue = question.answer_index ?? question.correct_option_index ?? question.answer_key
        const answer = typeof answerValue === 'number' ? answerValue : sourceOptions.findIndex((option: any, index: number) => option.is_correct || option.correct || option.id === answerValue || option.label === answerValue || option.text === answerValue || String.fromCharCode(65 + index) === answerValue)
        const importedTopic = String(question.topic_title ?? (topic ? titleOf(topic) : ''))
        const quizId = String(question.quiz_id ?? '')
        const quiz = data.quizzes.find(item => idOf(item) === quizId && isUuid(idOf(item)) && quizMatchesTopic(item, importedTopic, topic ? idOf(topic) : String(question.topic_id ?? '')))
        return { topic_title: importedTopic, quiz_id: quiz ? idOf(quiz) : '', prompt: String(question.prompt ?? ''), concept: String(question.concept ?? ''), explanation: String(question.explanation ?? ''), options: sourceOptions.map((option: any) => String(typeof option === 'string' ? option : option.text ?? option.label ?? '')), answer: Math.max(0, answer) }
      })
      if (!imported.length || imported.some((question: QuizQuestionDraft) => !question.prompt)) throw new Error('Each question needs a prompt and options.')
      update('quiz_questions', imported)
      setFormError('')
    } catch (reason) { setFormError(reason instanceof Error ? reason.message : 'Could not read the quiz JSON file.') }
  }
  const loadPracticeJson = async (file?: File) => {
    if (!file) return
    setPracticeImportErrors([])
    try {
      const parsed = JSON.parse(await file.text())
      if (!parsed || typeof parsed !== 'object') throw new Error('The JSON root must be an object containing an exam and questions array.')
      const entries = Array.isArray(parsed) ? parsed : parsed.questions
      if (!Array.isArray(entries)) throw new Error('The file needs a questions array.')
      if (!entries.length) throw new Error('The questions array is empty.')
      const sourceExamCode = String(parsed.exam?.code ?? '').trim()
      if (sourceExamCode && draft.exam_code.trim() && sourceExamCode.toLowerCase() !== draft.exam_code.trim().toLowerCase()) {
        throw new Error(`This file is for ${sourceExamCode}, but the certification form is set to ${draft.exam_code}.`)
      }
      const validationErrors = validateExamJson(entries)
      if (validationErrors.length) { setPracticeImportErrors(validationErrors); setFormError('Fix the question fields listed below, then upload the JSON again.'); return }
      const imported = entries.map((question: ApiRecord) => toPracticeDraft(question))
      const reviewEntries = entries.filter((question: ApiRecord) => question.needs_manual_review === true)
      setZipReviewQuestions([])
      setZipReviewWarning(reviewEntries.length ? `${entries.length - reviewEntries.length} questions are ready; ${reviewEntries.length} flagged question${reviewEntries.length === 1 ? ' needs' : 's need'} source review and will be excluded from the scorable bank.` : '')
      setZipReviewDetails(reviewEntries.map((item: ApiRecord, index: number) => `Question ${item.source_question_number ?? index + 1}: ${String(item.review_note ?? 'Manual review required')}`))
      retryKey.current = null
      setStagedSubmission(null)
      setDraft(current => ({ ...current, name: String(parsed.exam?.name ?? current.name), exam_code: sourceExamCode || current.exam_code, exam_questions: imported }))
      setFormError('')
    } catch (reason) { setPracticeImportErrors([]); setFormError(reason instanceof Error ? reason.message : 'Could not read the practice question JSON file.') }
  }
  const importCertificateZip = async (file?: File) => {
    if (!file) return
    if (!selectedZipCredential) { setFormError('Choose the provider and certification this ZIP belongs to.'); return }
    setZipImporting(true); setFormError(''); setZipReviewWarning(''); setZipReviewDetails([]); setZipReviewQuestions([]); setFieldErrors({}); setStagedSubmission(null); setLessonPreview([]); setCoverImagePreview(null)
    try {
      const imported = await api.inspectCertificateZip(file)
      const certificate = (imported.certificate ?? {}) as ApiRecord
      const importedCover = certificate.cover_image && typeof certificate.cover_image === 'object' ? certificate.cover_image as ApiRecord : null
      const coverPreviewUrl = String(importedCover?.preview_data_url ?? '')
      const coverImageFile = coverPreviewUrl && importedCover ? fileFromDataUrl(coverPreviewUrl, String(importedCover.filename ?? 'course-cover.png')) : null
      if (coverPreviewUrl && importedCover) setCoverImagePreview({ url: coverPreviewUrl, alt: String(importedCover.alt_text ?? 'Course cover image') })
      const manifestProviderId = String(certificate.provider_id ?? '').trim()
      if (manifestProviderId && data.providers.some(item => idOf(item) === manifestProviderId) && manifestProviderId !== zipRoadmapProviderId) throw new Error('The ZIP provider does not match the selected roadmap provider.')
      const providerId = zipRoadmapProviderId
      const roadmapName = String(selectedZipCredential.name ?? selectedZipCredential.credential_name ?? '')
      const roadmapCode = String(selectedZipCredential.code ?? selectedZipCredential.exam_code ?? '')
      const importedCode = String(certificate.code ?? '').trim()
      if ((importedCode && normalizeCertification(importedCode) !== normalizeCertification(roadmapCode)) || (certificate.name && normalizeCertification(certificate.name) !== normalizeCertification(roadmapName))) throw new Error('The ZIP certificate does not match the selected certification.')
      const existingCredential = selectedZipCredential
      const matchedCredentialId = draft.id || String(selectedZipCredential.credential_id ?? '')
      const importedTopics = list(imported.topics).map((topic, index) => {
        const topicTitle = String(topic.topic_title ?? topic.name ?? '')
        const slug = String(topic.slug ?? slugify(topicTitle))
        const html = String(topic.content_html ?? '')
        return { ...blankLesson(), topic_title: topicTitle, title: String(topic.title ?? topicTitle), slug, summary: String(topic.summary ?? ''), duration_minutes: Number(topic.duration_minutes) || 10, file: new File([html], `${slug || `topic-${index + 1}`}.html`, { type: 'text/html' }) }
      })
      const importedQuestions = list(imported.topics).flatMap(topic => list(topic.quiz_questions).map(question => {
        const options = list(question.options)
        const answer = options.findIndex(option => Boolean(option.is_correct))
        return { ...blankQuiz(), topic_title: String(topic.topic_title ?? topic.name ?? ''), prompt: String(question.prompt ?? ''), concept: String(question.concept ?? ''), explanation: String(question.explanation ?? ''), options: options.map(option => String(option.text ?? option.label ?? '')), answer: Math.max(0, answer) }
      }))
      const importedPracticeQuestions = list(imported.practice_questions).map(question => toPracticeDraft(question))
      const frontendRejected = importedPracticeQuestions.filter(question => !isPracticeQuestionReadyForBank(question)).map(question => ({
        type: question.question_type,
        reason: 'Required question content or a valid answer key is missing. This question will not be saved to the mock-test bank.',
        source_question_number: question.source_question_number,
        preview: question.source_json,
      }))
      const reviewItems = [...list(imported.practice_questions_needing_review), ...frontendRejected]
      const bankReadyCount = importedPracticeQuestions.filter(isPracticeQuestionReadyForBank).length
      setZipReviewQuestions(reviewItems)
      if (reviewItems.length) {
        const byReason = new Map<string, number>()
        reviewItems.forEach(item => {
          const type = String(item.type ?? 'other')
          const reason = String(item.reason ?? 'Question needs review')
          const key = `${type}\u0000${reason}`
          byReason.set(key, (byReason.get(key) ?? 0) + 1)
        })
        const details = Array.from(byReason, ([key, count]) => {
          const [type, reason] = key.split('\u0000')
          return `${count} ${type.replace(/_/g, ' ')}: ${reason}`
        })
        setZipReviewWarning(`${bankReadyCount} full-exam questions passed validation and will be saved. ${reviewItems.length} incomplete or unsupported questions are excluded from the mock-test bank.`)
        setZipReviewDetails(details)
      }
      const importedDraft: CertificationDraft = {
        ...makeDraft(), id: matchedCredentialId, provider_id: providerId, journey_step_id: String(selectedRoadmapStep?.id ?? ''),
        name: roadmapName,
        exam_code: roadmapCode, level: String(existingCredential?.level ?? certificate.level ?? draft.level),
        area: String(existingCredential.area ?? certificate.area ?? data.journeys.find(journey => idOf(journey) === String(selectedRoadmapStep?.journey_id))?.area ?? draft.area), url: String(certificate.url ?? selectedZipCredential.url ?? selectedRoadmapStep?.url ?? draft.url),
        prerequisite_id: draft.prerequisite_id, path_id: draft.path_id, learning_topics: importedTopics,
        quiz_questions: importedQuestions, exam_id: '', question_set_id: undefined,
        practice_version: draft.id ? (draft.practice_version ?? 1) + 1 : 1,
        replace_related_content: !!matchedCredentialId, exam_questions: importedPracticeQuestions,
      }
      setDraft(importedDraft)
      setNewProviderName('')
      const metadata: ApiRecord = buildCertificateOnboardingMetadata(importedDraft)
      const htmlFiles = importedTopics.map((topic, index) => ({ file_part: `html_${index}`, file: topic.file! }))
      if (coverImageFile && importedCover) {
        metadata.cover_image_file_part = String(importedCover.file_part ?? 'cover_image')
        metadata.cover_image_mime_type = String(importedCover.mime_type ?? coverImageFile.type)
        metadata.cover_image_alt = String(importedCover.alt_text ?? 'Course cover image')
        htmlFiles.push({ file_part: String(importedCover.file_part ?? 'cover_image'), file: coverImageFile })
      }
      const lessonContents = await Promise.all(importedTopics.map(async (topic, index) => ({
        ...(list(metadata.learning_topics)[index] ?? {}),
        topic_title: topic.topic_title, title: topic.title, slug: topic.slug,
        content_html: await topic.file!.text(),
      })))
      const fingerprint = JSON.stringify({ metadata, files: htmlFiles.map(({ file_part, file: htmlFile }) => [file_part, htmlFile.name, htmlFile.size, htmlFile.lastModified]) })
      if (!retryKey.current || retryKey.current.fingerprint !== fingerprint) retryKey.current = { fingerprint, key: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}` }
      setLessonPreview(lessonContents)
      setPublishedLessonIds([])
      setSaveResult(null)
      setStagedSubmission({ source: 'zip', metadata, htmlFiles, idempotencyKey: retryKey.current.key })
    } catch (reason) { setFormError(reason instanceof Error ? reason.message : 'Could not read this certificate ZIP.') }
    finally { setZipImporting(false) }
  }
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (busy) return; setFormError('')
    for (const source of draft.learning_topics) if (!source.topic_title.trim() || !source.title.trim() || !source.slug.trim() || !source.file) { setFormError('Complete the topic title, lesson title, slug, and HTML file for each topic.'); return }
    const quizIdsByTopic = Object.fromEntries(selectTopics.map(topicTitle => [topicTitle, quizzesForTopic(topicTitle).map(idOf)]))
    if (!validateLessonQuizQuestions(draft.quiz_questions, quizIdsByTopic)) { setFormError('Choose an existing quiz for the selected topic, complete each question, and provide at least two options with one correct answer.'); return }
    for (const question of draft.exam_questions) {
      if (question.needs_manual_review) continue
      if (!question.difficulty) { setFormError('Choose a difficulty for each practice question.'); return }
      if (question.question_html?.trim()) {
        let key: unknown
        try { key = JSON.parse(question.answer_key_text || JSON.stringify(question.answer_key ?? {})) } catch { setFormError('Each HTML question needs a valid JSON answer key.'); return }
        if (!key || typeof key !== 'object' || Array.isArray(key) || !Object.keys(key).length) { setFormError('Each HTML question needs a non-empty JSON answer key.'); return }
      } else if (['yes_no_statements', 'dropdown', 'hotspot', 'drag_drop_match', 'drag_drop_workflow'].includes(question.question_type)) {
        let key: ApiRecord = question.answer_key ?? {}
        try { key = JSON.parse(question.answer_key_text || JSON.stringify(key)) as ApiRecord } catch { setFormError('Each interactive question needs a valid JSON answer key.'); return }
        const responses = (key.responses ?? {}) as ApiRecord
        const statements = list(question.content?.statements)
        const validResponseMap = question.question_type === 'yes_no_statements'
          ? statements.length > 0 && statements.length === Object.keys(responses).length && statements.every(statement => String(statement.text ?? '').trim() && ['yes', 'no'].includes(String(responses[String(statement.id)] ?? '').toLowerCase()))
          : Object.keys(responses).length > 0
        if (!question.prompt.trim() || !Object.keys(question.content ?? {}).length || !validResponseMap) { setFormError('Complete the interactive question content and provide a valid answer for each answer area.'); return }
      } else if (!question.prompt.trim() || question.options.filter(option => option.trim()).length < 2 || !question.answers.length || question.answers.some(answer => !question.options[answer]?.trim()) || (question.question_type === 'single_choice' && question.answers.length !== 1)) {
        setFormError('Complete each practice question with question content and its correct answer key.'); return
      }
    }
    try {
      const htmlFiles = draft.learning_topics.filter(source => source.file).map((source, index) => ({ file_part: `html_${index}`, file: source.file! }))
      const metadata: ApiRecord = buildCertificateOnboardingMetadata(draft)
      if (draft.provider_id === '__new_provider__') metadata.new_provider_name = newProviderName.trim()
      const lessonContents = await Promise.all(draft.learning_topics.map(async (source, index) => ({
        ...(list(metadata.learning_topics)[index] ?? {}),
        topic_title: source.topic_title.trim(), title: source.title.trim(), slug: source.slug.trim(),
        content_html: await source.file!.text(),
      })))
      const fingerprint = JSON.stringify({ metadata, files: htmlFiles.map(({ file_part, file }) => [file_part, file.name, file.size, file.lastModified]) })
      if (!retryKey.current || retryKey.current.fingerprint !== fingerprint) retryKey.current = { fingerprint, key: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}` }
      setStagedSubmission({ source: 'manual', metadata, htmlFiles, idempotencyKey: retryKey.current.key })
      setSaveResult(null)
      setLessonPreview(lessonContents)
      setPublishedLessonIds([])
      setFormError('')
    } catch (reason) {
      if (reason instanceof ApiError) setFieldErrors(reason.fieldErrors)
    }
  }
  const submitToBackend = async () => {
    if (!stagedSubmission || busy) return
    setFormError('')
    try {
      await onSave(draft.id || null, stagedSubmission.metadata, stagedSubmission.htmlFiles, stagedSubmission.idempotencyKey)
      retryKey.current = null
      setSaveResult(null); setStagedSubmission(null); setLessonPreview([]); setFieldErrors({}); setFormError('')
      setDraft({ id: '', provider_id: '', journey_step_id: '', name: '', exam_code: '', level: '', area: '', url: '', prerequisite_id: '', path_id: '', learning_topics: [], quiz_questions: [], exam_id: '', exam_questions: [] })
      setPublishedLessonIds([])
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (reason) {
      if (reason instanceof ApiError) setFieldErrors(reason.fieldErrors)
    }
  }
  const selectTopics = Array.from(new Set(draft.learning_topics.map(source => source.topic_title.trim()).filter(Boolean)))
  const quizzesForTopic = (topicTitle: string) => {
    const topic = data.topics.find(item => titleOf(item).trim().toLowerCase() === topicTitle.trim().toLowerCase() || String(item.slug ?? '').toLowerCase() === slugify(topicTitle))
    const topicId = topic ? idOf(topic) : ''
    return data.quizzes.filter(quiz => isUuid(idOf(quiz)) && quizMatchesTopic(quiz, topicTitle, topicId))
  }
  const resultBody: ApiRecord = saveResult ? (saveResult.result ?? saveResult) : { certificate: { name: draft.name, code: draft.exam_code }, topics: lessonPreview }
  const resultTopics = list(resultBody.topics ?? resultBody.created_topics ?? resultBody.learning_topics)
  const resultQuizzes = list(resultBody.quizzes)
  const resultQuizQuestions = list(resultBody.quiz_questions ?? resultBody.questions_added)
  const resultPracticeBank: ApiRecord | null = resultBody.practice_bank?.question_set ?? resultBody.practice_bank ?? resultBody.question_set ?? null
  return <section className="admin-panel single-cert-panel">
    <div className="single-cert-title"><span>{draft.id ? 'EDIT CERTIFICATE' : 'NEW CERTIFICATE'}</span><div className="single-cert-title-row"><div><h2>{draft.id ? 'Edit certificate' : 'Onboard a certificate'}</h2><p>{draft.id ? 'Review and update the certificate and its learning content.' : 'Choose ZIP upload or manual onboarding. Review the content before submitting it.'}</p></div></div></div>
    {formError && <div className="admin-alert error" role="alert">{formError}</div>}
    {zipReviewWarning && <div className="admin-alert warning" role="status"><b>Question import review</b><p>{zipReviewWarning}</p><ul>{zipReviewDetails.map((detail, index) => <li key={`${index}-${detail}`}>{detail}</li>)}</ul></div>}
    {!stagedSubmission && <div className="onboarding-mode-tabs" role="tablist" aria-label="Certificate content editing method">
      <button type="button" role="tab" aria-selected={onboardMode === 'zip'} className={onboardMode === 'zip' ? 'active' : ''} onClick={() => { setOnboardMode('zip'); setFormError('') }}><span className="onboarding-mode-icon"><FileArchive size={18}/></span><span><b>Upload a ZIP package</b><small>Import lessons and questions together</small></span></button>
      <button type="button" role="tab" aria-selected={onboardMode === 'manual'} className={onboardMode === 'manual' ? 'active' : ''} onClick={() => { setOnboardMode('manual'); setFormError('') }}><span className="onboarding-mode-icon"><SlidersHorizontal size={18}/></span><span><b>Build it manually</b><small>Enter certificate details and content</small></span></button>
    </div>}
    {!stagedSubmission && onboardMode === 'zip' && <section className="single-cert-section zip-import-section">
      <div className="zip-import-heading"><span className="zip-import-icon"><FileArchive size={21}/></span><div><h3>{draft.id ? 'Replace certificate content' : 'Start with a ZIP package'}</h3><p>{draft.id ? 'Upload a complete package to replace this certificate’s lessons and questions. Learner history is retained.' : 'Choose the certification first. Matching roadmap paths will connect to this course automatically.'}</p></div></div>
      <div className="single-cert-grid zip-roadmap-selection">
        <label>Certification provider<select required value={zipRoadmapProviderId} disabled={!!draft.id} onChange={event => { setZipRoadmapProviderId(event.target.value); setZipCertificationId(''); update('journey_step_id', ''); update('provider_id', event.target.value) }}><option value="">Select a provider</option>{certificationProviders.map((provider, index) => <option key={idOf(provider) || index} value={idOf(provider)}>{String(provider.name ?? provider.display_name ?? titleOf(provider))}</option>)}</select><small>Select the organization that issues this certification.</small></label>
        <label>Certification<select required value={zipCertificationId} disabled={!zipRoadmapProviderId} onChange={event => { const id = event.target.value; const credential = providerCertifications.find(item => String(item.selection_key ?? item.id ?? '') === id); const code = String(credential?.code ?? credential?.exam_code ?? ''); const name = String(credential?.name ?? credential?.credential_name ?? ''); const step = roadmapSteps.find(item => item.provider_id === zipRoadmapProviderId && ((normalizeCertification(item.exam) && normalizeCertification(item.exam) === normalizeCertification(code)) || normalizeCertification(item.name) === normalizeCertification(name))); setZipCertificationId(id); update('journey_step_id', String(credential?.journey_step_id ?? step?.id ?? '')); if (credential) { update('name', name); update('exam_code', code); update('area', String(credential.area ?? '')); update('level', String(credential.level ?? '')); update('url', String(credential.url ?? step?.url ?? '')) } }}><option value="">Select a certification</option>{providerCertifications.map((item, index) => <option key={String(item.selection_key ?? item.id ?? index)} value={String(item.selection_key ?? item.id ?? '')}>{String(item.name ?? item.credential_name ?? 'Certification')}{(item.code ?? item.exam_code) ? ` · ${String(item.code ?? item.exam_code)}` : ''}</option>)}</select><small>Choose the certification name, not a roadmap. Matching roadmap paths connect automatically.</small></label>
      </div>
      <label className="question-json-upload">{zipImporting ? 'Reading ZIP and preparing preview…' : 'Choose a certificate ZIP'}<input type="file" accept=".zip,application/zip" disabled={zipImporting || busy || !selectedZipCredential} onChange={e => { void importCertificateZip(e.currentTarget.files?.[0]); e.currentTarget.value = '' }}/></label>
      {!selectedZipCredential && <p className="zip-roadmap-hint">Select a provider and certification to enable ZIP upload.</p>}
      <details className="zip-package-help"><summary>What should the ZIP contain?</summary><p>Include certificate metadata, HTML topic lessons, and optional images, videos, topic quizzes, or full exam questions. For a dashboard cover image, include a PNG, JPG, or WEBP and reference its file path in <code>metadata.json</code>. The package is checked and previewed before it is saved.</p></details>
    </section>}
    {!stagedSubmission && onboardMode === 'manual' && <form className="single-cert-form" onSubmit={submit}>
      <section className="single-cert-section"><div className="single-cert-section-title"><div><span className="onboard-step-label">STEP 1 · BASICS</span><h3>Certificate details</h3><p>Tell learners what this certification covers.</p></div></div><div className="single-cert-grid">
        <label>1. Certification provider / organization <select required aria-invalid={!!fieldError('certificate.provider_id', 'provider_id')} value={draft.provider_id} onChange={e => update('provider_id', e.target.value)}><option value="">Select a provider</option>{data.providers.map((provider, index) => <option key={idOf(provider) || index} value={idOf(provider)}>{String(provider.name ?? provider.display_name ?? titleOf(provider))}</option>)}<option value="__new_provider__">Add a provider or organization…</option></select>{draft.provider_id === '__new_provider__' && <input required maxLength={200} placeholder="Example: Python Institute or Databricks" value={newProviderName} onChange={e => setNewProviderName(e.target.value)} aria-label="New provider or organization name"/>}{fieldError('certificate.provider_id', 'provider_id') && <small className="field-error">{fieldError('certificate.provider_id', 'provider_id')}</small>}</label>
        <label>2. Certificate name <input required aria-invalid={!!fieldError('certificate.name', 'name')} placeholder="Example: Azure Fundamentals" value={draft.name} onChange={e => update('name', e.target.value)}/>{fieldError('certificate.name', 'name') && <small className="field-error">{fieldError('certificate.name', 'name')}</small>}</label>
        <label>3. Exam code <span className="certificate-optional">Optional</span><input aria-invalid={!!fieldError('certificate.code', 'code')} placeholder="Example: AZ-900" value={draft.exam_code} onChange={e => update('exam_code', e.target.value)}/>{fieldError('certificate.code', 'code') && <small className="field-error">{fieldError('certificate.code', 'code')}</small>}</label>
        <label>Level <input required aria-invalid={!!fieldError('certificate.level', 'level')} value={draft.level} onChange={e => update('level', e.target.value)}/>{fieldError('certificate.level', 'level') && <small className="field-error">{fieldError('certificate.level', 'level')}</small>}</label>
        <label>Subject area <input required aria-invalid={!!fieldError('certificate.area', 'area')} value={draft.area} onChange={e => update('area', e.target.value)}/>{fieldError('certificate.area', 'area') && <small className="field-error">{fieldError('certificate.area', 'area')}</small>}</label>
        <label className="single-cert-wide">Existing course path <span className="certificate-optional">Optional</span><select value={draft.path_id} onChange={e => update('path_id', e.target.value)}><option value="">Create a new learning path for this certificate</option>{data.paths.map((path, index) => <option key={idOf(path) || index} value={idOf(path)}>{titleOf(path)}</option>)}</select><small>Leave this blank for a new certificate. Onboarding should create its learner-facing path automatically. Choose an existing path only when these topics belong in that course.</small></label>
      </div></section>
      <section className="single-cert-section"><div className="single-cert-section-title"><div><span className="onboard-step-label">STEP 2 · PREREQUISITES</span><h3>Does this certification require another one first?</h3><p>Choose whether learners need to complete a prerequisite certificate.</p></div></div><div className="single-cert-radio"><label><input type="radio" name="has-prerequisite" checked={!draft.prerequisite_id} onChange={() => update('prerequisite_id', '')}/> No prerequisite</label><label><input type="radio" name="has-prerequisite" checked={!!draft.prerequisite_id} onChange={() => { if (!draft.prerequisite_id) update('prerequisite_id', data.credentials.find(item => idOf(item) !== draft.id) ? idOf(data.credentials.find(item => idOf(item) !== draft.id)!) : '') }}/> Yes, select one</label></div>{!!draft.prerequisite_id && <label className="single-cert-dependent">Prerequisite certificate<select aria-invalid={!!fieldError('prerequisite_credential_id')} required value={draft.prerequisite_id} onChange={e => update('prerequisite_id', e.target.value)}><option value="">Select prerequisite certificate</option>{data.credentials.filter(item => idOf(item) !== draft.id).map((item, index) => <option key={idOf(item) || index} value={idOf(item)}>{titleOf(item)}</option>)}</select>{fieldError('prerequisite_credential_id') && <small className="field-error">{fieldError('prerequisite_credential_id')}</small>}</label>}</section>
      <section className="single-cert-section lesson-html-section"><div className="single-cert-section-title"><div><span className="onboard-step-label">STEP 3 · LEARNING CONTENT</span><h3>Lessons and topic quizzes</h3><p>Add each topic’s HTML lesson and its own quiz questions together.</p></div><button type="button" onClick={() => update('learning_topics', [...draft.learning_topics, blankLesson()])}>+ Add topic</button></div>
        {draft.learning_topics.map((source, index) => {
          const topicQuestions = draft.quiz_questions.map((question, questionIndex) => ({ question, questionIndex })).filter(row => row.question.topic_title === source.topic_title)
          return <div className="single-cert-content-row" key={index}><b>Topic {index + 1}</b>
            <label>Topic title<input required aria-invalid={!!fieldError(`learning_topics.${index}.topic_title`)} placeholder="Example: Cloud Concepts" value={source.topic_title} onChange={e => { const value = e.target.value; const oldTitle = source.topic_title; setDraft(current => ({ ...current, learning_topics: current.learning_topics.map((item, i) => i === index ? { ...item, topic_title: value } : item), quiz_questions: current.quiz_questions.map(question => question.topic_title === oldTitle ? { ...question, topic_title: value } : question) })) }}/>{fieldError(`learning_topics.${index}.topic_title`) && <small className="field-error">{fieldError(`learning_topics.${index}.topic_title`)}</small>}</label>
            <label>Lesson title<input required value={source.title} onChange={e => update('learning_topics', draft.learning_topics.map((item, i) => i === index ? { ...item, title: e.target.value } : item))}/></label>
            <label>Slug<input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" placeholder="cloud-concepts" value={source.slug} onChange={e => update('learning_topics', draft.learning_topics.map((item, i) => i === index ? { ...item, slug: e.target.value } : item))}/></label>
            <label>HTML lesson<input required type="file" accept=".html,.htm,text/html" onChange={e => update('learning_topics', draft.learning_topics.map((item, i) => i === index ? { ...item, file: e.target.files?.[0] ?? null } : item))}/>{source.file && <small>Selected: {source.file.name}</small>}</label>
            <label>Summary <span className="certificate-optional">Optional</span><input value={source.summary} onChange={e => update('learning_topics', draft.learning_topics.map((item, i) => i === index ? { ...item, summary: e.target.value } : item))}/></label>
            <label>Estimated reading time <span className="certificate-optional">Minutes</span><input min="1" type="number" value={source.duration_minutes} onChange={e => update('learning_topics', draft.learning_topics.map((item, i) => i === index ? { ...item, duration_minutes: Number(e.target.value) } : item))}/></label>
            <div className="single-cert-wide topic-quiz-editor"><div className="single-cert-section-title"><div><h4>Quiz questions for {source.topic_title || `Topic ${index + 1}`}</h4><p>These questions are shown with this topic after the learner completes its lesson.</p></div><button type="button" disabled={!source.topic_title.trim()} onClick={() => update('quiz_questions', [...draft.quiz_questions, { ...blankQuiz(), topic_title: source.topic_title.trim() }])}>+ Add question</button></div>
              {topicQuestions.map(({ question, questionIndex }) => <div className="topic-quiz-question" key={questionIndex}><b>Question {questionIndex + 1}</b>
                {quizzesForTopic(source.topic_title).length > 1 && <label>Existing lesson quiz<select required value={question.quiz_id} onChange={e => update('quiz_questions', draft.quiz_questions.map((item, i) => i === questionIndex ? { ...item, quiz_id: e.target.value } : item))}><option value="">Choose quiz</option>{quizzesForTopic(source.topic_title).map(quiz => <option key={idOf(quiz)} value={idOf(quiz)}>{titleOf(quiz)}</option>)}</select></label>}
                <label>Question prompt<textarea required value={question.prompt} onChange={e => update('quiz_questions', draft.quiz_questions.map((item, i) => i === questionIndex ? { ...item, prompt: e.target.value } : item))}/></label>
                <label>Concept<input required value={question.concept} onChange={e => update('quiz_questions', draft.quiz_questions.map((item, i) => i === questionIndex ? { ...item, concept: e.target.value } : item))}/></label>
                <label>Explanation<textarea required value={question.explanation} onChange={e => update('quiz_questions', draft.quiz_questions.map((item, i) => i === questionIndex ? { ...item, explanation: e.target.value } : item))}/></label>
                <OptionsEditor options={question.options} answer={question.answer} onChange={(options, answer) => update('quiz_questions', draft.quiz_questions.map((item, i) => i === questionIndex ? { ...item, options, answer } : item))}/>
                <button type="button" className="single-cert-remove" onClick={() => update('quiz_questions', draft.quiz_questions.filter((_, i) => i !== questionIndex))}>Remove question</button>
              </div>)}
            </div>
            <button type="button" className="single-cert-remove" onClick={() => { update('learning_topics', draft.learning_topics.filter((_, i) => i !== index)); update('quiz_questions', draft.quiz_questions.filter(question => question.topic_title !== source.topic_title)) }}>Remove topic and its quiz</button>
          </div>
        })}
        <label className="question-json-upload">Load topic quiz questions from JSON<input type="file" accept="application/json,.json" onChange={e => void loadQuizJson(e.target.files?.[0])}/></label>
      </section>
      <section className="single-cert-section">
        <div className="single-cert-section-title"><div><span className="onboard-step-label">STEP 4 · PRACTICE</span><h3>Practice exam questions</h3><p>Build the mock exam learners can use to prepare. These questions are separate from topic quizzes.</p></div><button type="button" onClick={addPractice}>+ Add practice question</button></div>
        <label className="question-json-upload">Upload practice exam JSON<input type="file" accept="application/json,.json" onChange={e => { void loadPracticeJson(e.currentTarget.files?.[0]); e.currentTarget.value = '' }}/><small>Question text is treated as plain text. HTML in the JSON is never rendered.</small></label>
        {practiceImportErrors.length > 0 && <div className="admin-alert error" role="alert"><b>JSON validation errors</b><ul>{practiceImportErrors.map((message, index) => <li key={`${index}-${message}`}>{message}</li>)}</ul></div>}
        {draft.exam_questions.length > 0 && <label>Existing exam catalog entry <span className="certificate-optional">Optional</span><select value={draft.exam_id} onChange={e => update('exam_id', e.target.value)}><option value="">Create exam entry from certificate details</option>{data.exams.map((exam, i) => <option key={idOf(exam) || i} value={idOf(exam)}>{titleOf(exam)}</option>)}</select></label>}
        {draft.exam_questions.map((question, index) => <div className="single-cert-content-row" key={index}>
          <b>Practice question {index + 1}</b>
          <label className="single-cert-wide">Complete question and options as HTML <span className="certificate-optional">Optional for interactive questions</span><textarea rows={10} value={question.question_html ?? ''} placeholder={'<section><p>Question text…</p><label><input type="radio" data-response-id="answer" name="answer" value="option-a"> Option A</label></section>'} onChange={e => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, question_html: e.target.value } : item))}/></label>
          {question.question_html ? <label className="single-cert-wide">Answer key JSON<textarea rows={5} value={question.answer_key_text ?? JSON.stringify(question.answer_key ?? {}, null, 2)} onChange={e => { let answer_key: ApiRecord | undefined; try { answer_key = JSON.parse(e.target.value) as ApiRecord } catch { /* Keep the text editable until it becomes valid JSON. */ } update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, answer_key_text: e.target.value, ...(answer_key ? { answer_key } : {}) } : item)) }}/><small>Use the same response key as the HTML control name (or <code>data-response-id</code>). Example: <code>{'{"answer":"option-b"}'}</code> for a radio group named <code>answer</code>. Use <code>{'{"statement-1":"yes"}'}</code> for a named Yes/No control. HTML questions need answer controls and this separate key to be scored.</small></label> : ['yes_no_statements', 'dropdown', 'hotspot', 'drag_drop_match', 'drag_drop_workflow', 'image_choice'].includes(question.question_type) ? <>
          <label className="single-cert-wide">Question content JSON<textarea rows={8} value={JSON.stringify(question.content ?? {}, null, 2)} onChange={e => { let content: ApiRecord | undefined; try { content = JSON.parse(e.target.value) as ApiRecord } catch { /* Keep invalid JSON visible until corrected. */ } update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, content: content ?? { ...(item.content ?? {}), _invalid_json: e.target.value } } : item)) }}/></label>
          <label className="single-cert-wide">Answer key JSON<textarea rows={5} value={question.answer_key_text ?? JSON.stringify(question.answer_key ?? {}, null, 2)} onChange={e => { let answer_key: ApiRecord | undefined; try { answer_key = JSON.parse(e.target.value) as ApiRecord } catch { /* Keep the text editable until it becomes valid JSON. */ } update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, answer_key_text: e.target.value, ...(answer_key ? { answer_key } : {}) } : item)) }}/></label>
          </> : <>
          <label className="single-cert-wide">Question prompt<textarea aria-invalid={!!fieldError(`practice_bank.questions.${index}.prompt`)} required value={question.prompt} onChange={e => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, prompt: e.target.value } : item))}/>{fieldError(`practice_bank.questions.${index}.prompt`) && <small className="field-error">{fieldError(`practice_bank.questions.${index}.prompt`)}</small>}</label>
          <label>Concept<input aria-invalid={!!fieldError(`practice_bank.questions.${index}.concept`)} required value={question.concept} onChange={e => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, concept: e.target.value } : item))}/>{fieldError(`practice_bank.questions.${index}.concept`) && <small className="field-error">{fieldError(`practice_bank.questions.${index}.concept`)}</small>}</label>
          <label>Exam domain <span className="certificate-optional">Optional</span><input maxLength={200} placeholder="Example: Cloud concepts" value={question.domain} onChange={e => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, domain: e.target.value } : item))}/><small>Organize questions by exam domain. If blank, the topic or concept is used.</small></label>
          <label>Learning topic <span className="certificate-optional">Optional</span><select value={question.topic_title} onChange={e => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, topic_title: e.target.value } : item))}><option value="">No topic mapping</option>{selectTopics.map(title => <option key={title} value={title}>{title}</option>)}</select><small>Mapped questions can recommend a lesson and quiz when this topic needs work.</small></label>
          <label>Question type<select aria-invalid={!!fieldError(`practice_bank.questions.${index}.question_type`)} value={question.question_type} onChange={e => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, question_type: e.target.value, answers: e.target.value === 'multiple_select' ? item.answers : [item.answers[0] ?? 0] } : item))}><option value="single_choice">Single choice</option><option value="multiple_select">Select all that apply</option><option value="yes_no_statements">Yes / No statements</option><option value="dropdown">Dropdown</option><option value="drag_drop_match">Drag and drop match</option><option value="drag_drop_workflow">Drag and drop workflow</option><option value="image_choice">Image choice</option><option value="hotspot">Hotspot</option></select>{fieldError(`practice_bank.questions.${index}.question_type`) && <small className="field-error">{fieldError(`practice_bank.questions.${index}.question_type`)}</small>}</label>
          <label>Difficulty<select aria-invalid={!!fieldError(`practice_bank.questions.${index}.difficulty`)} value={question.difficulty} onChange={e => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, difficulty: e.target.value } : item))}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select>{fieldError(`practice_bank.questions.${index}.difficulty`) && <small className="field-error">{fieldError(`practice_bank.questions.${index}.difficulty`)}</small>}</label>
          <PracticeOptionsEditor options={question.options} answers={question.answers} multiple={question.question_type === 'multiple_select'} error={fieldError(`practice_bank.questions.${index}.options`, `practice_bank.questions.${index}.answer_key`)} onChange={(options, answers) => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, options, answers } : item))}/>
          {question.question_type === 'image_choice' && <label className="single-cert-wide">Image content JSON<textarea rows={5} value={JSON.stringify(question.content ?? {}, null, 2)} onChange={e => { let content: ApiRecord | undefined; try { content = JSON.parse(e.target.value) as ApiRecord } catch { /* Keep invalid JSON visible until corrected. */ } update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, content: content ?? {} } : item)) }}/></label>}
          </>}
          <label>Source page <span className="certificate-optional">Optional</span><input aria-invalid={!!fieldError(`practice_bank.questions.${index}.source_page`)} type="number" min="1" value={question.source_page} onChange={e => update('exam_questions', draft.exam_questions.map((item, i) => i === index ? { ...item, source_page: e.target.value } : item))}/>{fieldError(`practice_bank.questions.${index}.source_page`) && <small className="field-error">{fieldError(`practice_bank.questions.${index}.source_page`)}</small>}</label>
          <button type="button" className="single-cert-remove" onClick={() => update('exam_questions', draft.exam_questions.filter((_, i) => i !== index))}>Remove question</button>
        </div>)}
      </section>
      <section className="single-cert-section"><div className="single-cert-section-title"><div><span className="onboard-step-label">STEP 5 · REFERENCE</span><h3>Official certification link</h3><p>Give learners a link to the certification provider’s official page.</p></div></div><label className="single-cert-url">Certification page <span className="certificate-optional">Optional</span><input aria-invalid={!!fieldError('certificate.url', 'url')} type="url" placeholder="https://…" value={draft.url} onChange={e => update('url', e.target.value)}/>{fieldError('certificate.url', 'url') && <small className="field-error">{fieldError('certificate.url', 'url')}</small>}</label></section>
      <div className="single-cert-submit"><button className="admin-primary" disabled={busy}>{draft.id ? 'Preview certificate changes' : 'Preview certificate'}</button><span>This creates a preview only. Nothing is sent to the backend yet.</span>{draft.id && <button type="button" onClick={onCancelEdit}>Cancel edit</button>}</div>
    </form>}
    {stagedSubmission && (
      <section ref={previewRef} className="single-cert-preview learner-html-preview" role="status">
        <h3>{saveResult ? 'Submitted content preview' : 'Preview before submitting'}</h3>
        <p>{saveResult ? 'This certificate and its submitted learning content are published and available in the learner experience.' : 'This preview is local to your browser. Check the lessons and questions, then submit to publish them for learners.'}</p>
        <div className="public-preview">
          {coverImagePreview && <div className="public-preview-cover"><img src={coverImagePreview.url} alt={coverImagePreview.alt}/><div><span>YOUR ACTIVE PATH</span><h3>{draft.name || 'New certification'}</h3><p>This image will appear on the learner dashboard.</p></div></div>}
          <header><span>{draft.area || 'CERTIFICATION'}</span><h2>{draft.name || 'New certification'}</h2><p>{draft.exam_code}{draft.level ? ` · ${draft.level}` : ''}</p></header>
          {zipReviewQuestions.length > 0 && <section className="public-preview-quiz zip-question-review-preview">
            <h3>Imported questions to review <small>{zipReviewQuestions.length} · not ready for scoring</small></h3>
            <p>These review-only records are excluded from the mock-test bank and will not be saved for learners. Correct the missing or unsupported question content in the ZIP and upload it again when ready.</p>
            {zipReviewQuestions.map((item, index) => {
              const nestedPreview = (item.preview && typeof item.preview === 'object' ? item.preview : {}) as ApiRecord
              const preview = { ...item, ...nestedPreview } as ApiRecord
              const questionNumber = Number(item.source_question_number) || index + 1
              const html = [preview.question_html, preview.question_content, preview.html].find(value => typeof value === 'string' && value.trim())
              const prompt = [preview.prompt, preview.question, preview.question_text, preview.stem].find(value => typeof value === 'string' && value.trim())
              const options = list(preview.options ?? preview.choices ?? preview.answer_options).map(option => typeof option === 'object' ? String(option.text ?? option.label ?? option.value ?? '') : String(option)).filter(Boolean)
              const reviewContent = (preview.content && typeof preview.content === 'object' ? preview.content : {}) as ApiRecord
              const statements = list(reviewContent.statements).map(statement => typeof statement === 'object' ? String(statement.text ?? statement.statement ?? '') : String(statement)).filter(Boolean)
              const dropdownResponses = list(reviewContent.responses)
              const matchingItems = list(reviewContent.items)
              const matchingTargets = list(reviewContent.targets ?? reviewContent.answer_areas)
              return <details className="zip-review-question" key={String(item.id ?? questionNumber)} open={index === 0}>
                <summary>Question {questionNumber} · {String(item.type ?? 'question').replace(/_/g, ' ')}<small>{String(item.reason ?? 'Needs review')}</small></summary>
                <div className="zip-review-question-content">
                  {typeof item.source_file === 'string' && <p className="zip-review-source">Imported from: {item.source_file}</p>}
                  {typeof html === 'string'
                    ? <p className="exam-html-question plain-question-text">{html}</p>
                    : typeof prompt === 'string' && prompt
                      ? <p>{prompt}</p>
                      : <p className="empty-copy">The ZIP inspection response did not include question text. Restart the backend, then upload the ZIP again to inspect its question fields.</p>}
                  {statements.length > 0 && <ol>{statements.map((statement, statementIndex) => <li key={statementIndex}>{statement}</li>)}</ol>}
                  {options.length > 0 && <ol>{options.map((option, optionIndex) => <li key={optionIndex}>{option}</li>)}</ol>}
                  {dropdownResponses.map((response, responseIndex) => <div key={`response-${responseIndex}`}><p>{String(response.text_before ?? reviewContent.text_before ?? '')} [dropdown {responseIndex + 1}] {String(response.text_after ?? '')}</p><ol>{list(response.options).map((option, optionIndex) => <li key={optionIndex}>{String(option.text ?? option.label ?? '')}</li>)}</ol></div>)}
                  {(matchingItems.length > 0 || matchingTargets.length > 0) && <div className="zip-review-matching"><b>Items</b><ol>{matchingItems.map((item, itemIndex) => <li key={itemIndex}>{String(item.text ?? item.label ?? '')}</li>)}</ol><b>Targets</b><ol>{matchingTargets.map((target, targetIndex) => <li key={targetIndex}>{String(target.text ?? target.label ?? '')}</li>)}</ol></div>}
                  {preview.answer_key && Object.keys(preview.answer_key as ApiRecord).length > 0 && <details><summary>Imported answer key (admin review)</summary><pre>{JSON.stringify(preview.answer_key, null, 2)}</pre></details>}
                  {preview.instructions && <p><b>Instructions:</b> {String(preview.instructions)}</p>}
                  {preview.note && <p><b>Note:</b> {String(preview.note)}</p>}
                </div>
              </details>
            })}
          </section>}
          <section className="public-preview-topics">
            <h3>Learning topics</h3>
            {lessonPreview.map((lesson, index) => {
              const savedTopic = resultTopics.find(item => String(item.slug ?? '') === String(lesson.slug ?? '')) ?? resultTopics[index] ?? {}
              const topicId = idOf(savedTopic)
              const status = String(savedTopic.status ?? 'draft').toLowerCase()
              const isPublished = status === 'published' || publishedLessonIds.includes(topicId)
              return <article className="demo-html-preview-topic" key={`${lesson.slug}-${index}`}>
                <div className="public-preview-badge">TOPIC {index + 1}</div>
                <h4>{String(lesson.topic_title ?? '')}</h4>
                <b>{String(lesson.title ?? '')}</b>
                {lesson.summary && <p className="pdf-topic-summary">{String(lesson.summary)}</p>}
                <iframe title={`Learner preview: ${lesson.topic_title}`} sandbox="allow-popups allow-popups-to-escape-sandbox" loading="lazy" srcDoc={safeLessonPreviewDocument(String(lesson.content_html ?? ''))}/>
                <span className="public-preview-draft">{isPublished ? 'Published · visible to learners' : 'Will publish when submitted'}</span>
                {saveResult && !isPublished && topicId && <button type="button" disabled={busy} onClick={() => void onPublishLesson(savedTopic).then(() => setPublishedLessonIds(ids => [...ids, topicId])).catch(() => undefined)}>Review and publish lesson</button>}
              </article>
            })}
          </section>
          <PublicQuizPreview questions={resultQuizQuestions.length ? resultQuizQuestions : draft.quiz_questions}/>
          {draft.exam_questions.length > 0 && <AdminExamPreview examName={draft.name} examCode={draft.exam_code} questions={draft.exam_questions.map((question, index) => question.source_json ?? ({
            id: question.question_id ?? `admin-question-${index + 1}`,
            source_question_number: question.source_question_number ?? index + 1,
            type: question.question_type,
            prompt: question.prompt,
            concept: question.concept,
            difficulty: question.difficulty,
            source_page: question.source_page ? Number(question.source_page) : null,
            instructions: question.instructions,
            note: question.note,
            case_study: question.content?.case_study,
            options: question.options.map((text, optionIndex) => ({ id: `choice-${optionIndex + 1}`, text })),
            content: question.content ?? {},
            answer_key: question.answer_key ?? { option_ids: question.answers.map(answer => `choice-${answer + 1}`) },
            explanation: question.explanation,
            needs_manual_review: question.needs_manual_review,
            review_note: question.review_note,
          }))}/>}
        </div>
        <div className="onboarding-result-grid">
          <article><b>Certificate</b><small>{titleOf(resultBody.certificate ?? resultBody.credential ?? resultBody)}</small></article>
          <article><b>Topics saved</b><small>{lessonPreview.map(item => String(item.topic_title ?? '')).join(', ')}</small></article>
          {resultQuizzes.map((quiz, index) => <article key={idOf(quiz) || index}><b>{titleOf(quiz) || 'Lesson quiz'}</b><small>{quiz.created ? 'New quiz created' : 'Existing quiz reused'}</small><span className="public-preview-draft">Published · available with its topic</span></article>)}
          {draft.exam_questions.length > 0 && <article><b>Practice question bank</b><small>{resultPracticeBank ? `PUBLISHED · version ${resultPracticeBank.version ?? 1}` : 'Preview only · publishes when submitted'}</small>{saveResult && resultPracticeBank && <span>Available in Mock test</span>}</article>}
        </div>
        {!saveResult && <div className="single-cert-submit staged-submit"><button type="button" disabled={busy} onClick={() => { const source = stagedSubmission.source; setStagedSubmission(null); setLessonPreview([]); setOnboardMode(source === 'zip' ? 'zip' : 'manual'); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>{stagedSubmission.source === 'zip' ? 'Back to ZIP upload' : 'Back to edit'}</button><button type="button" className="admin-primary" disabled={busy} onClick={() => void submitToBackend()}>{busy ? 'Submitting…' : 'Submit to backend'}</button><span>Only this action sends the certificate and files to the backend.</span></div>}
      </section>
    )}
  </section>
}
function PublicQuizPreview({ questions }: { questions: any[] }) {
  const [activeIndex, setActiveIndex] = useState(0)
  const [showAnswer, setShowAnswer] = useState(false)
  useEffect(() => { setActiveIndex(0); setShowAnswer(false) }, [questions])
  if (!questions.length) return <section className="public-preview-quiz"><h3>Lesson quiz preview</h3><p>No lesson quiz questions were added.</p></section>
  const question = questions[Math.min(activeIndex, questions.length - 1)]
  const options = Array.isArray(question.options) ? question.options : []
  return <section className="public-preview-quiz">
    <div className="public-preview-quiz-heading"><div><h3>Lesson quiz preview</h3><span>Question {activeIndex + 1} of {questions.length}</span></div><button type="button" onClick={() => setShowAnswer(value => !value)}>{showAnswer ? 'Hide answer key' : 'Show answer key'}</button></div>
    <article className="public-preview-question"><span>QUESTION {activeIndex + 1}{question.topic_title ? ` · ${question.topic_title}` : ''}</span><h4>{question.prompt}</h4>{question.concept && <small>Concept: {question.concept}</small>}
      <ul>{options.map((option: any, optionIndex: number) => { const text = typeof option === 'string' ? option : String(option.text ?? option.label ?? option.title ?? ''); const correct = typeof option === 'string' ? optionIndex === Number(question.answer) : Boolean(option.is_correct ?? option.correct ?? optionIndex === Number(question.answer)); return <li className={showAnswer && correct ? 'is-correct' : ''} key={optionIndex}><i>{String.fromCharCode(65 + optionIndex)}</i>{text}{showAnswer && correct && <b>Correct answer</b>}</li>})}</ul>
      {showAnswer && question.explanation && <p className="public-preview-explanation"><b>Explanation:</b> {question.explanation}</p>}
    </article>
    <div className="public-preview-quiz-nav"><button type="button" disabled={activeIndex === 0} onClick={() => { setActiveIndex(index => index - 1); setShowAnswer(false) }}>Previous question</button><button type="button" disabled={activeIndex === questions.length - 1} onClick={() => { setActiveIndex(index => index + 1); setShowAnswer(false) }}>Next question</button></div>
    <p className="public-preview-note">This preview follows the learner quiz layout. Answer keys are hidden unless you choose “Show answer key”.</p>
  </section>
}
function OptionsEditor({ options, answer, error, onChange }: { options: string[]; answer: number; error?: string; onChange: (options: string[], answer: number) => void }) {
  const radioName = useId()
  return <fieldset className="single-cert-options"><legend>Options (choose the one correct answer)</legend>{options.map((option, index) => <label key={index}><input type="radio" name={radioName} checked={answer === index} onChange={() => onChange(options, index)}/><input required={index < 2} placeholder={`Option ${String.fromCharCode(65 + index)}`} value={option} onChange={e => onChange(options.map((value, i) => i === index ? e.target.value : value), answer)}/><span>{answer === index ? 'Correct answer' : ''}</span></label>)}{error && <small className="field-error">{error}</small>}</fieldset>
}
function PracticeOptionsEditor({ options, answers, multiple, error, onChange }: { options: string[]; answers: number[]; multiple: boolean; error?: string; onChange: (options: string[], answers: number[]) => void }) {
  const groupName = useId()
  return <fieldset className="single-cert-options"><legend>Answer options {multiple ? '(select all correct answers)' : '(select the correct answer)'}</legend>{options.map((option, index) => <label key={index}><input type={multiple ? 'checkbox' : 'radio'} name={groupName} checked={answers.includes(index)} onChange={() => onChange(options, multiple ? answers.includes(index) ? answers.filter(answer => answer !== index) : [...answers, index] : [index])}/><input required={index < 2} placeholder={`Option ${String.fromCharCode(65 + index)}`} value={option} onChange={e => onChange(options.map((value, i) => i === index ? e.target.value : value), answers)}/><span>{answers.includes(index) ? 'Correct answer' : ''}</span></label>)}{error && <small className="field-error">{error}</small>}</fieldset>
}
