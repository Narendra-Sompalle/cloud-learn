import { useEffect, useState } from 'react'
import CertificateShare from './CertificateShare'
import RefundPolicy from './RefundPolicy'
import { ArrowRight, Bell, CalendarDays, CircleHelp, ExternalLink, MessageSquareText, Target } from 'lucide-react'
import { api, type ApiRecord, type StudyGoal, type StudyPlan } from './api'
import type { Certification, CourseCertificate } from './types'
import './learner-features.css'
import './learner-feature-api.css'

type Props = { learnerId: string; catalog: Certification[] }
const asList = (value: unknown): ApiRecord[] => Array.isArray(value) ? value as ApiRecord[] : value && typeof value === 'object' ? ['items', 'data', 'articles', 'tickets', 'results'].map(key => (value as ApiRecord)[key]).find(Array.isArray) ?? [] : []
const displayDate = (value?: string) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)) : 'Date not provided'
export default function LearnerFeatures({ learnerId, catalog }: Props) {
  const [goal, setGoal] = useState<StudyGoal | null>(null)
  const [plan, setPlan] = useState<StudyPlan | null>(null)
  const [helpArticles, setHelpArticles] = useState<ApiRecord[]>([])
  const [tickets, setTickets] = useState<ApiRecord[]>([])
  const [ticketDetail, setTicketDetail] = useState<ApiRecord | null>(null)
  const [goalError, setGoalError] = useState('')
  const [planError, setPlanError] = useState('')
  const [helpError, setHelpError] = useState('')
  const [ticketError, setTicketError] = useState('')
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState('')
  const [refundOpen, setRefundOpen] = useState(false)
  const [goalDraft, setGoalDraft] = useState<StudyGoal>({ weekly_minutes: 180, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', reminders_enabled: false, reminder_time: null, reminder_channel: null })
  const [planDraft, setPlanDraft] = useState({ path_id: catalog[0]?.id ?? '', target_date: '', weekly_minutes: 300, available_days: [0, 2, 4] as number[] })
  const [helpQuery, setHelpQuery] = useState('')
  const [ticketForm, setTicketForm] = useState({ category: 'account', subject: '', message: '' })

  useEffect(() => {
    let live = true
    const load = async () => {
      const tasks = await Promise.allSettled([
        api.studyGoal(learnerId), api.studyPlan(learnerId), api.helpArticles(''), api.supportTickets(learnerId),
      ])
      if (!live) return
      const errorText = (result: PromiseSettledResult<unknown>) => result.status === 'rejected' ? (result.reason instanceof Error ? result.reason.message : 'Could not load this section.') : ''
      if (tasks[0].status === 'fulfilled') { setGoal(tasks[0].value); setGoalDraft(tasks[0].value) } else setGoalError(errorText(tasks[0]))
      if (tasks[1].status === 'fulfilled') { setPlan(tasks[1].value); setPlanDraft({ path_id: tasks[1].value.path_id || catalog[0]?.id || '', target_date: tasks[1].value.target_date, weekly_minutes: tasks[1].value.weekly_minutes, available_days: tasks[1].value.available_days }) } else setPlanError(errorText(tasks[1]))
      if (tasks[2].status === 'fulfilled') { setHelpArticles(asList(tasks[2].value)) } else setHelpError(errorText(tasks[2]))
      if (tasks[3].status === 'fulfilled') { setTickets(asList(tasks[3].value)) } else setTicketError(errorText(tasks[3]))
    }
    void load()
    return () => { live = false }
  }, [learnerId])
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(''), 2600); return () => window.clearTimeout(timer) }, [toast])

  const saveGoal = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy('goal'); setGoalError('')
    try { const body: StudyGoal = { weekly_minutes: goalDraft.weekly_minutes, timezone: goalDraft.timezone, reminders_enabled: goalDraft.reminders_enabled, reminder_time: goalDraft.reminders_enabled ? goalDraft.reminder_time : null, reminder_channel: goalDraft.reminders_enabled ? goalDraft.reminder_channel : null }; const saved = await api.updateStudyGoal(learnerId, body); setGoal(saved); setGoalDraft(saved); setToast('Study goal preferences saved.') }
    catch (reason) { setGoalError(reason instanceof Error ? reason.message : 'Could not save study goal.') }
    finally { setBusy('') }
  }
  const savePlan = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy('plan'); setPlanError('')
    try { const saved = await api.updateStudyPlan(learnerId, planDraft); setPlan(saved); setToast('Study plan saved.') }
    catch (reason) { setPlanError(reason instanceof Error ? reason.message : 'Could not save study plan.') }
    finally { setBusy('') }
  }
  const searchHelp = async (event: React.FormEvent) => {
    event.preventDefault(); setHelpError('')
    try { setHelpArticles(asList(await api.helpArticles(helpQuery.trim()))) }
    catch (reason) { setHelpError(reason instanceof Error ? reason.message : 'Could not search help articles.') }
  }
  const submitTicket = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy('ticket'); setTicketError('')
    try { const created = await api.createSupportTicket(learnerId, ticketForm); setTickets(current => [created, ...current.filter(item => item.id !== created.id)]); setTicketForm({ category: 'account', subject: '', message: '' }); setToast('Support request submitted.') }
    catch (reason) { setTicketError(reason instanceof Error ? reason.message : 'Could not submit support request.') }
    finally { setBusy('') }
  }
  const openTicket = async (id: string) => {
    setBusy(`ticket-${id}`); setTicketError('')
    try { setTicketDetail(await api.supportTicket(learnerId, id)) }
    catch (reason) { setTicketError(reason instanceof Error ? reason.message : 'Could not load ticket details.') }
    finally { setBusy('') }
  }

  return <div className="learner-features-page">
    <header className="learner-features-header"><div><div className="eyebrow"><span className="eyebrow-line"/> YOUR LEARNING ROUTINE</div><h1>Learning and support</h1><p>Manage your study plan and get help.</p></div><span className="demo-pill">Connected to your account</span></header>
    <div className="profile-feature-heading"><h2>Study planning</h2><p>Set a weekly target and plan toward an exam date.</p></div>
    <div className="learner-feature-grid">
      <section className="feature-card feature-goal"><div className="feature-card-title"><span className="feature-icon"><Target size={17}/></span><div><h2>Weekly study goal</h2><small>Reminder preferences only · no reminders are sent</small></div></div><form onSubmit={saveGoal}><label className="feature-field">Minutes per week<input type="number" min="30" step="15" required value={goalDraft.weekly_minutes} onChange={event => setGoalDraft(value => ({ ...value, weekly_minutes: Number(event.target.value) }))}/></label><label className="feature-field">Timezone<input required value={goalDraft.timezone} onChange={event => setGoalDraft(value => ({ ...value, timezone: event.target.value }))}/></label><label className="toggle-row"><span><Bell size={15}/> Enable reminder preference</span><input type="checkbox" checked={goalDraft.reminders_enabled} onChange={event => setGoalDraft(value => ({ ...value, reminders_enabled: event.target.checked }))}/></label>{goalDraft.reminders_enabled && <div className="reminder-options"><label>Preferred time<input type="time" value={goalDraft.reminder_time ?? ''} onChange={event => setGoalDraft(value => ({ ...value, reminder_time: event.target.value || null }))}/></label><label>Channel<select value={goalDraft.reminder_channel ?? ''} onChange={event => setGoalDraft(value => ({ ...value, reminder_channel: event.target.value || null }))}><option value="">Choose</option><option value="email">Email</option><option value="push">Push</option></select></label></div>}<button className="button primary" disabled={busy === 'goal'}>{busy === 'goal' ? 'Saving…' : 'Save preferences'}</button></form>{goal?.completed_minutes != null && <div className="goal-progress"><div><span>Recorded this week</span><b>{goal.completed_minutes} min</b></div><div className="goal-track"><i style={{ width: `${Math.min(100, goal.completed_minutes / Math.max(1, goal.weekly_minutes) * 100)}%` }}/></div></div>}{goalError && <p className="feature-error" role="alert">{goalError}</p>}</section>

      <section className="feature-card"><div className="feature-card-title"><span className="feature-icon"><CalendarDays size={17}/></span><div><h2>Study plan by exam date</h2><small>Plan items come from the backend</small></div></div><form onSubmit={savePlan}><label className="feature-field">Learning path<select required value={planDraft.path_id} onChange={event => setPlanDraft(value => ({ ...value, path_id: event.target.value }))}>{catalog.map(course => <option key={course.id} value={course.id}>{course.provider} · {course.name}</option>)}</select></label><label className="feature-field">Target exam date<input type="date" min={new Date().toISOString().slice(0, 10)} required value={planDraft.target_date} onChange={event => setPlanDraft(value => ({ ...value, target_date: event.target.value }))}/></label><label className="feature-field">Minutes per week<input type="number" min="30" step="15" required value={planDraft.weekly_minutes} onChange={event => setPlanDraft(value => ({ ...value, weekly_minutes: Number(event.target.value) }))}/></label><fieldset className="days-picker"><legend>Available days</legend>{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day, index) => <label key={day} className={planDraft.available_days.includes(index) ? 'selected' : ''}><input type="checkbox" checked={planDraft.available_days.includes(index)} onChange={event => setPlanDraft(value => ({ ...value, available_days: event.target.checked ? [...value.available_days, index].sort() : value.available_days.filter(item => item !== index) }))}/>{day}</label>)}</fieldset><button className="button primary" disabled={busy === 'plan'}>{busy === 'plan' ? 'Saving…' : 'Save study plan'}</button></form>{plan?.items?.length ? <ul className="plan-api-list">{plan.items.map(item => <li key={`${item.topic_id}-${item.date}`}><span>{displayDate(item.date)}</span><b>{item.title}</b><small>{item.estimated_minutes} min · {item.status}</small></li>)}</ul> : plan && <p className="feature-empty">The saved plan has no scheduled items yet.</p>}{planError && <p className="feature-error" role="alert">{planError}</p>}</section>

      <div className="profile-feature-heading help-feature-heading"><div><h2>Help and support</h2><p>Find help articles or contact the support team.</p></div><button type="button" className="terms-link" onClick={() => setRefundOpen(true)}>Refund Policy</button></div>
      <section className="feature-card"><div className="feature-card-title"><span className="feature-icon"><CircleHelp size={17}/></span><div><h2>Help center</h2><small>Search published help articles</small></div></div><form className="help-search-form" onSubmit={searchHelp}><input value={helpQuery} onChange={event => setHelpQuery(event.target.value)} placeholder="Search help articles…"/><button className="button subtle-button">Search</button></form>{helpError && <p className="feature-error" role="alert">{helpError}</p>}{helpArticles.length ? helpArticles.map((article, index) => <article className="help-api-article" key={String(article.id ?? index)}><b>{String(article.title ?? 'Help article')}</b><p>{String(article.summary ?? article.excerpt ?? article.body ?? '')}</p>{article.url && <a href={String(article.url)} target="_blank" rel="noreferrer">Read article <ExternalLink size={12}/></a>}</article>) : !helpError && <p className="feature-empty">No help articles were returned.</p>}</section>

      <section className="feature-card"><div className="feature-card-title"><span className="feature-icon"><CircleHelp size={17}/></span><div><h2>Support</h2><small>Submit a request and view backend replies</small></div></div><form className="support-form" onSubmit={submitTicket}><label className="feature-field">Category<select value={ticketForm.category} onChange={event => setTicketForm(value => ({ ...value, category: event.target.value }))}><option value="account">Account</option><option value="billing">Billing and refunds</option><option value="course">Course content</option><option value="technical">Technical issue</option><option value="privacy">Privacy request</option><option value="copyright">Copyright / IP report</option><option value="other">Other</option></select></label>{ticketForm.category === 'copyright' && <p className="feature-empty">Identify the work, link to the material in Cloud Learning, explain your authority to report it, and include a good-faith statement.</p>}{ticketForm.category === 'privacy' && <p className="feature-empty">Describe your privacy question or request. Do not include passwords or payment credentials.</p>}<label className="feature-field">Subject<input required maxLength={160} value={ticketForm.subject} onChange={event => setTicketForm(value => ({ ...value, subject: event.target.value }))}/></label><label className="feature-field">Message<textarea required maxLength={4000} value={ticketForm.message} onChange={event => setTicketForm(value => ({ ...value, message: event.target.value }))}/></label><button className="button primary" disabled={busy === 'ticket'}>{busy === 'ticket' ? 'Submitting…' : 'Submit request'}</button></form>{ticketError && <p className="feature-error" role="alert">{ticketError}</p>}<div className="ticket-list">{tickets.map((ticket, index) => { const id = String(ticket.id ?? ticket.ticket_id ?? ''); return <button key={id || index} onClick={() => id && void openTicket(id)} disabled={!id || busy === `ticket-${id}`}><span><b>{String(ticket.subject ?? 'Support request')}</b><small>{String(ticket.status ?? 'Status unavailable')}</small></span><ArrowRight size={14}/></button> })}{tickets.length === 0 && !ticketError && <p className="feature-empty">No support requests were returned.</p>}</div>{ticketDetail && <article className="ticket-detail"><div><b>{String(ticketDetail.subject ?? 'Support request')}</b><small>{String(ticketDetail.status ?? '')}</small></div><p>{String(ticketDetail.message ?? '')}</p>{Array.isArray(ticketDetail.replies) && ticketDetail.replies.map((reply: ApiRecord, index: number) => <blockquote key={String(reply.id ?? index)}><b>{String(reply.author ?? 'Support')}</b><p>{String(reply.message ?? reply.body ?? '')}</p>{reply.created_at && <small>{displayDate(String(reply.created_at))}</small>}</blockquote>)}</article>}</section>
    </div>
    {toast && <div className="feature-toast" role="status">{toast}</div>}
    {refundOpen && <RefundPolicy onClose={() => setRefundOpen(false)}/>}
  </div>
}


export function CourseCompletionActions({ learnerId, path, certificate }: { learnerId: string; path: Certification; certificate: CourseCertificate }) {
  const [feedbackType, setFeedbackType] = useState<'course' | 'exam'>('course')
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [feedbackMessage, setFeedbackMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const submitFeedback = async (event: React.FormEvent) => {
    event.preventDefault()
    setBusy(true); setFeedbackMessage('')
    try {
      await api.submitLearnerFeedback(learnerId, { target_type: feedbackType, target_id: feedbackType === 'course' ? path.id : certificate.id, rating, comment: comment.trim() || null })
      setFeedbackMessage('Thanks for sharing your feedback.'); setComment('')
    } catch (reason) { setFeedbackMessage(reason instanceof Error ? reason.message : 'Could not submit feedback.') }
    finally { setBusy(false) }
  }
  return <section className="course-completion-actions-panel">
    <div className="profile-feature-heading"><h2>Celebrate your certification</h2><p>Your course is complete. Share feedback and let others know you earned this certificate.</p></div>
    <div className="learner-feature-grid completion-actions-grid">
      <section className="feature-card completed-feedback-card"><div className="feature-card-title"><span className="feature-icon"><MessageSquareText size={17}/></span><div><h2>How was your learning experience?</h2><small>Your feedback helps improve this course and exam</small></div></div><form onSubmit={submitFeedback}><label className="feature-field">Feedback for<select value={feedbackType} onChange={event => setFeedbackType(event.target.value as 'course' | 'exam')}><option value="course">Completed course</option><option value="exam">Final exam</option></select></label><div className="rating-row" role="radiogroup" aria-label="Rate your completed course or exam">{[1,2,3,4,5].map(value => <button type="button" key={value} aria-label={`${value} stars`} aria-pressed={rating === value} className={rating >= value ? 'active' : ''} onClick={() => setRating(value)}><span>★</span></button>)}</div><textarea className="feature-feedback-input" maxLength={1000} placeholder="What worked well or could be clearer? (optional)" value={comment} onChange={event => setComment(event.target.value)}/><button className="button primary" disabled={busy || !rating}>{busy ? 'Saving…' : 'Send feedback'}</button></form>{feedbackMessage && <p className="feature-status" role="status">{feedbackMessage}</p>}</section>
      <CertificateShare key={certificate.id} learnerId={learnerId} certificate={certificate}/>
    </div>
  </section>
}
