import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { isInlineDropdown, normalizeBankQuestion, isQuestionRenderable, unavailableQuestionReason } from './questionBank'
import { ExamPrompt, PracticeQuestionRenderer } from './PracticeTest'
import type { PracticeQuestion } from './types'

type JsonRecord = Record<string, any>
type ResponseValue = string | string[] | Record<string, string | string[]>
type Props = { examName: string; examCode: string; questions: JsonRecord[] }

const typeOf = (q: JsonRecord) => String(q.type ?? q.question_type ?? '').toLowerCase().replace(/[ -]/g, '_')
const visualMissing = (q: JsonRecord) => typeOf(q) === 'hotspot' && !(q.content?.image && q.content?.hotspots?.length) && !q.content?.statements?.length && !q.content?.sentence_completion

export default function AdminExamPreview({ examName, examCode, questions }: Props) {
  const normalized = useMemo(() => questions.map((q, index) => {
    const safeQuestion = { ...q }
    delete safeQuestion.question_html
    const safeContent = q.content && typeof q.content === 'object' ? { ...q.content } : {}
    delete safeContent.question_html
    return normalizeBankQuestion({
      ...safeQuestion,
      id: String(q.id ?? `preview-question-${index + 1}`),
      question_type: q.type ?? q.question_type,
      prompt: String(q.prompt ?? ''),
      content: safeContent,
      options: Array.isArray(q.options) ? q.options : [],
      ...(q.case_study ? { case_study: q.case_study } : {}),
    })
  }), [questions])
  const [index, setIndex] = useState(0)
  const [answers, setAnswers] = useState<Record<string, ResponseValue>>({})
  const [visualLoadFailed, setVisualLoadFailed] = useState(false)
  const current = normalized[index]
  useEffect(() => setVisualLoadFailed(false), [current?.id])

  const goTo = (next: number) => setIndex(Math.max(0, Math.min(next, questions.length - 1)))
  const changeAnswer = (value: ResponseValue) => {
    if (current) setAnswers(previous => ({ ...previous, [current.id]: value }))
  }

  return <section className="admin-exam-simulation" aria-label="Uploaded exam question preview">
    <header className="admin-exam-toolbar admin-exam-preview-toolbar">
      <span>{examName || 'Practice exam'}{examCode ? ` · ${examCode}` : ''}</span>
      <span>Question preview · {questions.length} questions</span>
    </header>
    {current ? <>
      <div className="admin-exam-question-title"><span>QUESTION {index + 1} OF {questions.length}</span><span>Domain: {current.concept || 'General'}</span></div>
      <div className="admin-exam-question-body">
        {current.case_study && <aside className="exam-case-study"><b>{typeof current.case_study === 'string' ? 'Case study' : current.case_study.title || 'Case study'}</b><p>{typeof current.case_study === 'string' ? current.case_study : current.case_study.content || current.case_study.body || ''}</p></aside>}
        {!isInlineDropdown(current) && <ExamPrompt prompt={current.prompt}/>}
        {current.exam_instruction && <p className="exam-pdf-instruction">{current.exam_instruction}</p>}
        {current.exam_note && <p className="exam-pdf-note"><b>NOTE:</b> {current.exam_note}</p>}
        {current.image_url && !visualLoadFailed && <img className="exam-question-image" src={current.image_url} alt={typeof current.content?.image === 'object' ? current.content.image.alt ?? 'Question visual' : 'Question visual'} onError={() => setVisualLoadFailed(true)}/>}
        {questions[index]?.needs_manual_review === true && <div className="admin-exam-review-note" role="note"><b>Manual review required</b><p>{String(questions[index].review_note ?? 'This question is not ready for scoring.')}</p></div>}
        {visualLoadFailed || visualMissing(questions[index]) || !isQuestionRenderable(current) ? <div className="admin-exam-review-note" role="status">{String(questions[index]?.review_note ?? (visualLoadFailed ? 'The referenced visual could not be loaded. Use an accessible image URL or include the asset in the certificate ZIP.' : unavailableQuestionReason(current)))}</div> : <PracticeQuestionRenderer question={current as PracticeQuestion} response={answers[current.id]} onChange={changeAnswer}/>}
      </div>
      <footer className="admin-exam-navigation"><button type="button" disabled={index === 0} onClick={() => goTo(index - 1)}><ArrowLeft size={15}/>Previous question</button><button type="button" className="primary" disabled={index === questions.length - 1} onClick={() => goTo(index + 1)}>Next question <ArrowRight size={15}/></button></footer>
    </> : <p>No questions to preview.</p>}
  </section>
}
