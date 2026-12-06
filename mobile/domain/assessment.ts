import { parseDocument, DomUtils } from 'htmlparser2'
import { normalizeBankQuestion, rendererKind } from './questionBank'
import type { PracticeQuestion, QuestionResponse } from './assessment-types'
export type AnswerField = { id: string; label: string; kind: 'single' | 'multiple' | 'text' | 'number'; options: { id: string; text: string }[] }
export function htmlAnswerFields(html: string): AnswerField[] {
  const doc = parseDocument(html)
  const fields = new Map<string, AnswerField>()
  const elements = DomUtils.findAll(node => Boolean(['input', 'select'].includes(node.name) || node.attribs['data-hotspot-id'] || node.attribs['data-drop-target-id']), doc.children)
  const draggables = DomUtils.findAll(node => Boolean(node.attribs['data-drag-item-id']), doc.children).map(node => ({ id: node.attribs['data-drag-item-id'], text: DomUtils.getText(node).trim() }))
  for (const node of elements) {
    const a = node.attribs
    if (node.name === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'password'].includes(a.type)) continue
    const hotspot = a['data-hotspot-id']
    const target = a['data-drop-target-id']
    const id = hotspot ? 'hotspot' : target || a['data-response-id'] || a['data-statement-id'] || a.name || 'answer'
    const kind = a.type === 'checkbox' ? 'multiple' : node.name === 'input' && !['radio', 'checkbox'].includes(a.type) ? a.type === 'number' ? 'number' : 'text' : 'single'
    const labelNode = node.parent && 'name' in node.parent && node.parent.name === 'label' ? node.parent : a.id ? DomUtils.findOne(item => item.name === 'label' && item.attribs.for === a.id, doc.children) : null
    const label = (a['aria-label'] || (labelNode ? DomUtils.getText(labelNode) : '') || a.placeholder || `Answer area ${fields.size + 1}`).trim().slice(0, 600)
    const field = fields.get(id) ?? { id, label, kind, options: [] }
    if (hotspot) field.options.push({ id: hotspot, text: a['aria-label'] || DomUtils.getText(node).trim() || `Region ${field.options.length + 1}` })
    else if (target) field.options = draggables
    else if (node.name === 'select') field.options = DomUtils.findAll(item => item.name === 'option', node.children).filter(item => Boolean(item.attribs.value || item.attribs['data-option-id'])).map(item => ({ id: item.attribs['data-option-id'] || item.attribs.value, text: DomUtils.getText(item).trim() }))
    else if (['single', 'multiple'].includes(kind)) { const value = a['data-option-id'] || a.value; if (value) field.options.push({ id: value, text: label }) }
    fields.set(id, field)
  }
  return [...fields.values()]
}
export function answerFields(question: PracticeQuestion): AnswerField[] {
  if (question.question_html) return htmlAnswerFields(question.question_html)
  const kind = rendererKind(question)
  const content = question.content ?? {}
  if (kind === 'dropdown') return (content.dropdown_responses ?? []).map((row, i) => ({ id: row.id, label: [row.text_before || `Answer area ${i + 1}`, row.text_after].filter(Boolean).join(' … '), kind: 'single', options: row.options }))
  if (kind === 'yes_no_statements' || kind === 'hotspot' && question.statements?.length && !question.image_url) return (question.statements ?? content.statements ?? []).map(row => ({ id: row.id, label: row.text, kind: 'single', options: row.options?.length ? row.options : question.options.length ? question.options : [{ id: 'yes', text: 'Yes' }, { id: 'no', text: 'No' }] }))
  if (kind === 'hotspot' && question.hotspots?.length) return [{ id: 'hotspot', label: 'Select the region in the reference image', kind: 'single', options: question.hotspots.map((row, index) => ({ id: row.id, text: row.label || `Region ${index + 1}` })) }]
  if (kind === 'hotspot' && question.sentence_completion) return [{ id: 'blank-1', label: question.sentence_completion, kind: 'single', options: question.statements?.[0]?.options ?? question.options }]
  if (['drag_drop', 'drag_drop_match', 'drag_drop_workflow'].includes(kind)) {
    const workflow = kind === 'drag_drop_workflow'
    const items = workflow ? content.modules ?? [] : content.items ?? question.matching_items ?? question.options
    const targets = workflow ? (content.workflow_nodes ?? []).filter(node => node.kind === 'answer_slot').map((row, i) => ({ id: row.id, text: row.label || row.text || `Module position ${i + 1}` })) : content.answer_areas ?? question.match_targets ?? []
    return targets.map(row => ({ id: row.id, label: row.text, kind: 'single', options: items }))
  }
  return []
}
export function nativeQuestion(raw: unknown) {
  const question = normalizeBankQuestion(raw)
  const record = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const content = record.content && typeof record.content === 'object' ? record.content as Record<string, unknown> : {}
  const html = typeof record.question_html === 'string' ? record.question_html : typeof content.question_html === 'string' ? content.question_html : undefined
  return { ...question, question_type: question.question_type || 'single_choice', ...(html ? { question_html: html } : {}) }
}
export function supportsQuestion(raw: unknown): boolean {
  const q = nativeQuestion(raw)
  const fields = answerFields(q)
  if (fields.length) return fields.every(field => field.kind === 'text' || field.kind === 'number' || field.options.length > 0)
  return !q.question_html && ['single_choice', 'multiple_select', 'image_choice'].includes(rendererKind(q)) && q.options.length > 0 && (rendererKind(q) !== 'image_choice' || Boolean(q.image_url))
}
export function answerComplete(raw: unknown, response?: QuestionResponse): boolean {
  const q = nativeQuestion(raw)
  const fields = answerFields(q)
  if (fields.length) {
    const values = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
    return fields.every(field => Array.isArray(values[field.id]) ? (values[field.id] as string[]).length > 0 : Boolean(String(values[field.id] ?? '').trim()))
  }
  if (rendererKind(q) === 'multiple_select') return Array.isArray(response) && (q.content?.required_selections ? response.length === q.content.required_selections : response.length > 0)
  return typeof response === 'string' && response.length > 0
}
export function readableAnswer(raw: unknown, response: unknown): string {
  if (response == null || response === '') return 'Not answered'
  const q = nativeQuestion(raw)
  const fields = answerFields(q)
  const options = [...q.options, ...fields.flatMap(field => field.options)]
  const label = (value: unknown) => options.find(item => item.id === value)?.text ?? String(value)
  if (Array.isArray(response)) return response.map(label).join('; ') || 'Not answered'
  if (typeof response === 'object') return Object.entries(response).map(([key, value]) => `${fields.find(field => field.id === key)?.label ?? 'Answer'}: ${Array.isArray(value) ? value.map(label).join('; ') : label(value)}`).join('\n') || 'Not answered'
  return label(response)
}

/** Legacy practice results store even single-choice selections as an ID array. */
export function reviewAnswer(raw: unknown, response: unknown): QuestionResponse | undefined {
  if (response == null) return undefined
  const question = nativeQuestion(raw)
  if (Array.isArray(response) && !answerFields(question).length && ['single_choice', 'image_choice'].includes(rendererKind(question))) {
    return response.length === 1 && typeof response[0] === 'string' ? response[0] : undefined
  }
  return response as QuestionResponse
}
