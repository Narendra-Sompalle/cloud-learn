import PageIntro from './adventure/PageIntro'
import { motion } from 'framer-motion'
import { AdventureDialog } from './adventure/ui'
import { useEffect, useId, useRef, useState } from 'react'
import { ArrowLeft, MessageCircle, Plus, RefreshCw, Search, Send, ThumbsUp, X } from 'lucide-react'
import { discussionApi, type DiscussionPost, type DiscussionQuestion, type DiscussionAnswer, type DiscussionDraft, type DiscussionPage, type DiscussionReport } from './discussionApi'
import MarkdownMessage from './MarkdownMessage'
import './discussions.css'

const date = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
export const parseDiscussionTags = (value: string) => [...new Set(value.split(',').map(tag => tag.trim().toLowerCase()).filter(Boolean))]
const failure = (reason: unknown) => reason instanceof Error ? reason.message : 'This action could not be completed. Please try again.'

export function DiscussionAuthor({ post }: { post: DiscussionPost }) {
  return <div className="discussion-author"><span className="discussion-avatar" aria-hidden="true">{post.author_name.trim().slice(0, 1).toUpperCase() || '?'}</span><span><b>{post.author_name}{post.is_owner ? ' (You)' : ''}</b><time dateTime={post.created_at}>{date(post.created_at)}</time></span></div>
}

export function DiscussionQuestionCard({ question, onOpen, onTag, onVote, online, working }: { question: DiscussionQuestion; onOpen: () => void; onTag: (tag: string) => void; onVote: () => void; online: boolean; working: boolean }) {
  return <motion.article layout whileHover={{ y: -3 }} transition={{ type: 'spring', stiffness: 220, damping: 25 }} className="discussion-card"><button className="discussion-question-title" onClick={onOpen}>{question.title}</button>
    <div className="discussion-tags">{question.course && <span className="discussion-course">{question.course.name}</span>}{question.tags.map(tag => <button key={tag} onClick={() => onTag(tag)}>{tag}</button>)}</div>
    <footer><div className="discussion-counts"><DiscussionVote post={question} online={online} working={working} onVote={onVote} compact/><button onClick={onOpen}><MessageCircle size={16}/>{question.answer_count} {question.answer_count === 1 ? 'answer' : 'answers'}</button></div><DiscussionAuthor post={question}/></footer>
  </motion.article>
}

export function DiscussionVote({ post, online, working, onVote, compact = false, kind = 'question' }: { post: DiscussionPost; online: boolean; working: boolean; onVote: () => void; compact?: boolean; kind?: 'question' | 'answer' }) {
  const [showOwnMessage, setShowOwnMessage] = useState(false)
  const messageId = useId()
  const ownMessage = `This is your ${kind}. You can't vote for it.`
  return <div className={`discussion-vote-control ${compact ? 'compact' : ''}`}>
    <button type="button" className={`discussion-vote ${compact ? 'discussion-vote-inline' : ''} ${post.voted ? 'selected' : ''}`} aria-label={`${post.voted ? 'Remove helpful vote' : 'Vote helpful'} · ${post.votes} votes`} aria-pressed={post.voted} aria-describedby={showOwnMessage && post.is_owner ? messageId : undefined} disabled={!online || working} title={post.is_owner ? ownMessage : post.voted ? 'Remove your helpful vote' : 'Mark this post as helpful'} onBlur={() => setShowOwnMessage(false)} onClick={() => { if (post.is_owner) { setShowOwnMessage(true); return } onVote() }}><ThumbsUp size={compact ? 16 : 19}/><motion.b key={post.votes} initial={{ scale: .8 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 400 }} aria-live="polite">{post.votes}</motion.b>{compact && <span>{post.votes === 1 ? 'vote' : 'votes'}</span>}</button>
    {showOwnMessage && post.is_owner && <span id={messageId} className="discussion-own-vote-message" role="status">{ownMessage}</span>}
  </div>
}

function ReportPost({ disabled, onReport }: { disabled: boolean; onReport: (reason: string) => Promise<boolean> }) {
  const [reason, setReason] = useState('')
  return <details className="discussion-report"><summary>Report post</summary><form onSubmit={event => { event.preventDefault(); void onReport(reason).then(ok => { if (ok) setReason('') }) }}><label>Reason<textarea required minLength={5} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} disabled={disabled}/></label><button className="button subtle-button" disabled={disabled || reason.trim().length < 5}>Send report</button></form></details>
}

export function DiscussionQuestionForm({ initial, courses, online, working, onSave, onCancel }: { initial?: DiscussionQuestion; courses: { id: string; name: string }[]; online: boolean; working: boolean; onSave: (draft: DiscussionDraft) => void; onCancel: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [body, setBody] = useState(initial?.body ?? '')
  const [tags, setTags] = useState(initial?.tags.join(', ') ?? '')
  const [courseId, setCourseId] = useState(initial?.course?.id ?? '')
  const [preview, setPreview] = useState(false)
  const [suggestions, setSuggestions] = useState<string[]>([])
  const normalized = parseDiscussionTags(tags)
  const fragment = tags.split(',').slice(-1)[0]?.trim() ?? ''
  useEffect(() => {
    if (!online || !fragment) { setSuggestions([]); return }
    const controller = new AbortController()
    const timer = window.setTimeout(() => { void discussionApi.tags(fragment, controller.signal).then(items => setSuggestions(items.map(item => item.tag).filter(tag => !normalized.includes(tag)))).catch(() => {}) }, 300)
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [tags, online])
  return <form className="discussion-form discussion-card" onSubmit={event => { event.preventDefault(); onSave({ title: title.trim(), body: body.trim(), tags: normalized, course_id: courseId || null }) }}>
    <h2>{initial ? 'Edit your question' : 'Ask the community a question'}</h2>
    <label>Your question<input aria-label="Your question" autoFocus required minLength={5} maxLength={200} value={title} onChange={event => setTitle(event.target.value)} placeholder="What would you like to know?" disabled={working}/></label>
    <label>Description<textarea aria-label="Description" required minLength={10} maxLength={10000} rows={9} value={body} onChange={event => setBody(event.target.value)} placeholder="Describe your question and what you’ve tried. You can include code in triple backticks." disabled={working}/></label>
    <button className="text-link" type="button" onClick={() => setPreview(value => !value)}>{preview ? 'Hide preview' : 'Preview formatting'}</button>{preview && <div className="discussion-content discussion-preview"><MarkdownMessage content={body}/></div>}
    <label>Course (optional)<select aria-label="Course (optional)" value={courseId} onChange={event => setCourseId(event.target.value)} disabled={working}><option value="">General discussion</option>{courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}</select></label>
    <label>Tags<input aria-label="Tags" value={tags} maxLength={310} onChange={event => setTags(event.target.value)} placeholder="azure, cloud-basics, az-900" disabled={working}/></label><small>Add up to 10 tags, separated by commas.</small>
    <div className="discussion-tags">{normalized.map(tag => <span key={tag}>{tag}</span>)}</div>{suggestions.length > 0 && <div className="discussion-tag-suggestions" aria-label="Suggested tags">{suggestions.map(tag => <button type="button" key={tag} onClick={() => setTags([...parseDiscussionTags(tags.split(',').slice(0, -1).join(',')), tag].join(', ') + ', ')}>{tag}</button>)}</div>}
    {normalized.length > 10 && <p role="alert">You can add up to 10 tags.</p>}
    <div className="discussion-actions"><button type="button" className="button subtle-button" disabled={working} onClick={onCancel}>Cancel</button><button className="button primary" disabled={!online || working || title.trim().length < 5 || body.trim().length < 10 || normalized.length > 10}><Send size={16}/>{working ? 'Saving…' : initial ? 'Save changes' : 'Post question'}</button></div>
  </form>
}

export default function Discussions({ online, questionId = '', onNavigate }: { online: boolean; questionId?: string; onNavigate: (id?: string) => void }) {
  const [questions, setQuestions] = useState<DiscussionPage<DiscussionQuestion>>({ items: [], next_offset: null })
  const [question, setQuestion] = useState<DiscussionQuestion | null>(null)
  const [answers, setAnswers] = useState<DiscussionPage<DiscussionAnswer>>({ items: [], next_offset: null })
  const [courses, setCourses] = useState<{ id: string; name: string }[]>([])
  const [searchInput, setSearchInput] = useState(''), [search, setSearch] = useState(''), [tag, setTag] = useState(''), [courseId, setCourseId] = useState('')
  const [sort, setSort] = useState('trending'), [answerSort, setAnswerSort] = useState('votes'), [mine, setMine] = useState(false)
  const [offset, setOffset] = useState(0), [answerOffset, setAnswerOffset] = useState(0), [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [actionError, setActionError] = useState(''), [notice, setNotice] = useState(''), [working, setWorking] = useState(false)
  const [form, setForm] = useState<'ask' | 'edit' | null>(null), [answerForm, setAnswerForm] = useState(false), [answerBody, setAnswerBody] = useState(''), [editingAnswer, setEditingAnswer] = useState('')
  const busy = useRef(false)
  useEffect(() => { if (online) void discussionApi.courses().then(setCourses).catch(() => {}) }, [online])
  useEffect(() => { setQuestion(null); setAnswerOffset(0); setForm(null); setAnswerForm(false); setAnswerBody(''); setEditingAnswer(''); setActionError(''); setNotice('') }, [questionId])
  useEffect(() => {
    if (!online) { setLoading(false); return }
    const controller = new AbortController()
    setLoading(true); setError('')
    const load = questionId ? Promise.all([discussionApi.question(questionId, controller.signal), discussionApi.answers(questionId, answerSort, answerOffset, controller.signal)]).then(([q, a]) => { if (!controller.signal.aborted) { setQuestion(q); setAnswers(a) } }) : discussionApi.questions({ search, tag, course_id: courseId, sort, mine, offset }, controller.signal).then(value => { if (!controller.signal.aborted) setQuestions(value) })
    void load.catch(reason => { if (!controller.signal.aborted) setError(failure(reason)) }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [online, questionId, search, tag, courseId, sort, mine, offset, answerSort, answerOffset, refresh])
  useEffect(() => {
    if (!online) return
    const update = () => { if (!busy.current) setRefresh(value => value + 1) }
    window.addEventListener('focus', update)
    const timer = window.setInterval(update, 30000)
    return () => { window.removeEventListener('focus', update); window.clearInterval(timer) }
  }, [online])
  const act = async (action: () => Promise<void>, success = '') => {
    if (busy.current || !online) return false
    busy.current = true; setWorking(true); setActionError(''); setNotice('')
    try { await action(); setNotice(success); setRefresh(value => value + 1); return true }
    catch (reason) { setActionError(failure(reason)); return false }
    finally { busy.current = false; setWorking(false) }
  }
  const chooseTag = (value: string) => { setTag(value); setOffset(0); if (questionId) onNavigate() }
  const voteQuestion = (post: DiscussionQuestion) => act(async () => {
    const result = await discussionApi.vote(post.id, !post.voted)
    setQuestions(current => ({ ...current, items: current.items.map(item => item.id === post.id ? { ...item, ...result } : item) }))
    setQuestion(current => current?.id === post.id ? { ...current, ...result } : current)
  })
  const deletePost = (answerId?: string) => { if (window.confirm(`Delete this ${answerId ? 'answer' : 'question'}?`)) void act(async () => { await discussionApi.remove(questionId, answerId); if (!answerId) onNavigate() }, 'Post removed.') }
  const feedTags = [...new Set([...(tag ? [tag] : []), ...questions.items.flatMap(item => item.tags)])].slice(0, 7)
  const report = (reason: string, answerId?: string) => act(async () => { await discussionApi.report(questionId, reason, answerId) }, 'Report sent to moderation.')
  return <section className="discussions"><PageIntro compact eyebrow="LEARN TOGETHER" title="Q&A Discussions" description="Ask a question, share what you know, and learn from the community." icon={MessageCircle}/>
    {!online && <p className="discussion-notice" role="status">Discussions require a connection. Connect to load questions and post answers.</p>}
    {(error || actionError) && <div className="discussion-error" role="alert">{actionError || error}<button className="text-link" onClick={() => { setActionError(''); setRefresh(value => value + 1) }}>Try again</button></div>}
    {notice && <p className="discussion-notice" role="status">{notice}</p>}
    {form && <AdventureDialog title={form === 'edit' ? 'Edit question' : 'Ask the community'} className="adv-community-dialog" onClose={() => { if (!working) setForm(null) }}><DiscussionQuestionForm key={`${form}-${questionId}`} initial={form === 'edit' ? question ?? undefined : undefined} courses={courses} online={online} working={working} onCancel={() => setForm(null)} onSave={draft => void act(async () => { const saved = await discussionApi.saveQuestion(draft, form === 'edit' ? questionId : undefined); setForm(null); onNavigate(saved.id) }, form === 'edit' ? 'Question updated.' : 'Question posted.')}/></AdventureDialog>}{questionId ? <>
      <button className="back-link" onClick={() => onNavigate()} disabled={working}><ArrowLeft size={16}/>All discussions</button>
      {loading && !question ? <p role="status">Loading discussion…</p> : question && <>
        <article className="discussion-card discussion-detail"><DiscussionVote post={question} online={online} working={working} onVote={() => void voteQuestion(question)}/><div className="discussion-post-main"><h2>{question.title}</h2><div className="discussion-content"><MarkdownMessage content={question.body}/></div><div className="discussion-tags">{question.course && <span className="discussion-course">{question.course.name}</span>}{question.tags.map(value => <button key={value} onClick={() => chooseTag(value)}>{value}</button>)}</div><DiscussionAuthor post={question}/><div className="discussion-post-actions">{question.is_owner && <button className="text-link" disabled={working || !online} onClick={() => setForm('edit')}>Edit question</button>}{question.can_delete && <button className="text-link" disabled={working || !online} onClick={() => deletePost()}>Delete question</button>}<ReportPost disabled={working || !online} onReport={reason => report(reason)}/></div></div></article>
        <div className="discussion-answer-heading"><h2>{question.answer_count} {question.answer_count === 1 ? 'answer' : 'answers'}</h2><label className="sr-only" htmlFor="answer-sort">Sort answers</label><select id="answer-sort" value={answerSort} onChange={event => { setAnswerSort(event.target.value); setAnswerOffset(0) }}><option value="votes">Most helpful</option><option value="newest">Newest</option></select><button className="button primary" disabled={!online || working} onClick={() => { setAnswerForm(true); setEditingAnswer(''); setAnswerBody('') }}><Plus size={16}/>Write an answer</button></div>
        {answerForm && <form className="discussion-card discussion-form" onSubmit={event => { event.preventDefault(); void act(async () => { await discussionApi.saveAnswer(questionId, answerBody.trim(), editingAnswer || undefined); setAnswerForm(false); setAnswerBody(''); setEditingAnswer(''); setAnswerOffset(0) }, editingAnswer ? 'Answer updated.' : 'Answer posted.') }}><label>{editingAnswer ? 'Edit your answer' : 'Your answer'}<textarea aria-label={editingAnswer ? 'Edit your answer' : 'Your answer'} autoFocus required minLength={2} maxLength={10000} rows={6} value={answerBody} onChange={event => setAnswerBody(event.target.value)} disabled={working}/></label><small>Explain your reasoning. Markdown, links and code blocks are supported.</small><div className="discussion-actions"><button className="button subtle-button" type="button" disabled={working} onClick={() => setAnswerForm(false)}>Cancel</button><button className="button primary" disabled={!online || working || answerBody.trim().length < 2}>{working ? 'Saving…' : editingAnswer ? 'Save answer' : 'Post answer'}</button></div></form>}
        {!answers.items.length && !loading && <div className="discussion-empty"><MessageCircle size={27}/><h3>Be the first to help</h3><p>No answers yet. Share an explanation or an example.</p></div>}
        {answers.items.map(answer => <article className="discussion-card discussion-detail" key={answer.id}><DiscussionVote kind="answer" post={answer} online={online} working={working} onVote={() => void act(async () => { await discussionApi.vote(questionId, !answer.voted, answer.id) })}/><div className="discussion-post-main"><div className="discussion-content"><MarkdownMessage content={answer.body}/></div><DiscussionAuthor post={answer}/><div className="discussion-post-actions">{answer.is_owner && <button className="text-link" disabled={!online || working} onClick={() => { setEditingAnswer(answer.id); setAnswerBody(answer.body); setAnswerForm(true) }}>Edit answer</button>}{answer.can_delete && <button className="text-link" disabled={!online || working} onClick={() => deletePost(answer.id)}>Delete answer</button>}<ReportPost disabled={!online || working} onReport={reason => report(reason, answer.id)}/></div></div></article>)}
        <DiscussionPaging offset={answerOffset} next={answers.next_offset} disabled={loading || !online || working} onChange={setAnswerOffset}/>
      </>}
    </> : <>
      <form className="discussion-search" onSubmit={event => { event.preventDefault(); setSearch(searchInput.trim()); setOffset(0) }}><label className="sr-only" htmlFor="discussion-search">Search discussions</label><Search size={19}/><input id="discussion-search" value={searchInput} maxLength={200} onChange={event => setSearchInput(event.target.value)} placeholder="Search questions and discussions…"/><button className="button subtle-button" disabled={!online}>Search</button></form>
      <div className="discussion-toolbar"><label><span className="sr-only">Sort discussions</span><select value={sort} onChange={event => { setSort(event.target.value); setOffset(0) }}><option value="trending">Trending</option><option value="newest">Newest</option><option value="unanswered">Unanswered</option><option value="votes">Most helpful</option></select></label><label><span className="sr-only">Filter by course</span><select value={courseId} onChange={event => { setCourseId(event.target.value); setOffset(0) }}><option value="">All courses</option>{courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}</select></label><label className="discussion-mine"><input type="checkbox" checked={mine} onChange={event => { setMine(event.target.checked); setOffset(0) }}/>My questions</label><button className="icon-button" aria-label="Refresh discussions" disabled={!online || loading} onClick={() => setRefresh(value => value + 1)}><RefreshCw size={18}/></button><button className="button primary discussion-ask" disabled={!online || working} onClick={() => setForm('ask')}><Plus size={17}/>Ask a question</button></div>
      {!questionId && feedTags.length > 0 && <div className="adv-community-topics" role="group" aria-label="Topics in this feed"><button type="button" className={!tag ? 'is-selected' : ''} aria-pressed={!tag} onClick={() => { setTag(''); setOffset(0) }}>All topics</button>{feedTags.map(value => <button type="button" key={value} className={tag === value ? 'is-selected' : ''} aria-pressed={tag === value} onClick={() => chooseTag(value)}># {value}</button>)}</div>}
      {(search || courseId || mine) && <div className="adv-filter-summary"><span>Showing your filtered discussions</span><button type="button" onClick={() => { setSearch(''); setSearchInput(''); setCourseId(''); setMine(false); setTag(''); setOffset(0) }}>Clear filters <X size={12}/></button></div>}
      {tag && <div className="discussion-tags"><button onClick={() => { setTag(''); setOffset(0) }}>{tag}<X size={13} aria-label="Clear tag filter"/></button></div>}
      {loading && !questions.items.length ? <div className="adv-discussion-loading" role="status"><span className="sr-only">Loading discussions…</span>{[0, 1, 2].map(index => <div key={index} className="adv-skeleton-card" aria-hidden="true"><i/><i/><div><i/><i/></div></div>)}</div> : !questions.items.length && !error ? <div className="discussion-empty"><MessageCircle size={30}/><h2>{search || tag || mine || courseId ? 'No matching questions' : 'Start a conversation'}</h2><p>{online ? 'Ask a question or try another search.' : 'Questions will appear when you reconnect.'}</p></div> : questions.items.map(q => <DiscussionQuestionCard key={q.id} question={q} onOpen={() => onNavigate(q.id)} onTag={chooseTag} online={online} working={working} onVote={() => void voteQuestion(q)}/>)}
      <DiscussionPaging offset={offset} next={questions.next_offset} disabled={loading || !online || working} onChange={setOffset}/>
    </>}
  </section>
}

function DiscussionPaging({ offset, next, disabled, onChange }: { offset: number; next: number | null; disabled: boolean; onChange: (offset: number) => void }) {
  return <div className="discussion-paging"><button className="button subtle-button" disabled={disabled || !offset} onClick={() => onChange(Math.max(0, offset - 20))}>Previous</button><span>Page {Math.floor(offset / 20) + 1}</span><button className="button subtle-button" disabled={disabled || next === null} onClick={() => next !== null && onChange(next)}>Next</button></div>
}

export function DiscussionModeration() {
  const [page, setPage] = useState<DiscussionPage<DiscussionReport>>({ items: [], next_offset: null }), [offset, setOffset] = useState(0), [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(true), [working, setWorking] = useState(false), [error, setError] = useState('')
  useEffect(() => { let live = true; setLoading(true); setError(''); void discussionApi.reports(offset).then(value => { if (live) setPage(value) }).catch(reason => { if (live) setError(failure(reason)) }).finally(() => { if (live) setLoading(false) }); return () => { live = false } }, [offset, refresh])
  const resolve = async (id: string, remove: boolean) => { if (working) return; setWorking(true); setError(''); try { await discussionApi.resolve(id, remove); setRefresh(value => value + 1) } catch (reason) { setError(failure(reason)) } finally { setWorking(false) } }
  return <section className="discussions"><h1>Discussion moderation</h1><p>Review community reports. Removing a question also hides its answers.</p>{error && <p className="discussion-error" role="alert">{error}</p>}<button className="button subtle-button" disabled={loading || working} onClick={() => setRefresh(value => value + 1)}><RefreshCw size={15}/>Refresh reports</button>{loading ? <p role="status">Loading reports…</p> : !page.items.length ? <div className="discussion-empty"><h2>No open reports</h2></div> : page.items.map(report => <article className="discussion-card" key={report.id}><h2>{report.title}</h2><div className="discussion-content"><MarkdownMessage content={report.body}/></div><p className="discussion-report-reason">{report.reason}</p>{report.removed && <p>This post has already been removed.</p>}<div className="discussion-actions"><button className="button subtle-button" disabled={working} onClick={() => void resolve(report.id, false)}>Keep post and resolve</button><button className="button primary" disabled={working || report.removed} onClick={() => void resolve(report.id, true)}>Remove post and resolve</button></div></article>)}<DiscussionPaging offset={offset} next={page.next_offset} disabled={loading || working} onChange={setOffset}/></section>
}
