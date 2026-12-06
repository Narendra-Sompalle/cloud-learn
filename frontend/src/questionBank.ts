import type { PracticeOption, PracticeQuestion, PracticeQuestionContent } from './types'

type RecordValue = Record<string, unknown>
export type ExamPromptBlock = { kind: 'paragraph' | 'note'; text: string } | { kind: 'bullets'; items: string[] }

const record = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}
const text = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback
const option = (value: unknown, _index: number): PracticeOption | null => {
  const raw = record(value)
  const id = text(raw.id ?? raw.option_id ?? raw.value)
  const label = text(raw.label)
  const choiceLabel = text(raw.choice_label)
  // Some API responses use `label` for the answer text; others use it for
  // the letter marker (A/B/C) and `text` for the actual answer. Prefer text.
  const display = text(raw.text) || label || choiceLabel
  return id && display ? { id, text: display, ...(label ? { label } : {}), ...(choiceLabel ? { choice_label: choiceLabel } : {}), ...(typeof raw.position === 'number' ? { position: raw.position } : {}) } : null
}
const options = (value: unknown): PracticeOption[] => Array.isArray(value) ? value.map(option).filter((item): item is PracticeOption => item !== null).sort((left, right) => (left.position ?? 0) - (right.position ?? 0)) : []
const mediaUrl = (raw: RecordValue, content: RecordValue) => {
  const rawMedia = Array.isArray(raw.media) ? record(raw.media[0]) : record(raw.media)
  const media = Array.isArray(content.media) ? record(content.media[0]) : record(content.media)
  const image = record(content.image)
  const reference = record(raw.media_reference ?? content.media_reference ?? content.image_reference)
  return text(raw.image_url ?? raw.media_url ?? rawMedia.url ?? rawMedia.asset_url ?? media.url ?? media.asset_url ?? image.url ?? image.asset_path ?? reference.url ?? reference.asset_url ?? content.image_url ?? (typeof content.image === 'string' ? content.image : undefined))
}

/** Convert the public bank contract into the existing renderer model using a field whitelist. */
export function normalizeBankQuestion(value: unknown): PracticeQuestion {
  const raw = record(value)
  const sourceContent = record(raw.content)
  const rawType = text(raw.question_type ?? raw.type ?? raw.interaction_type).toLowerCase()
  const normalizedType = rawType.replace(/[ -]/g, '_')
  const questionType = normalizedType === 'matching' || normalizedType === 'match' || normalizedType === 'drag_and_drop' ? 'drag_drop_match' : normalizedType === 'dropdown_completion' ? 'dropdown' : normalizedType
  const questionOptions = normalizedType === 'yes_no_statements'
    ? [{ id: 'yes', text: 'Yes' }, { id: 'no', text: 'No' }]
    : options(raw.options ?? sourceContent.options)
  const statements = Array.isArray(sourceContent.statements) ? sourceContent.statements.map((value, index) => {
    const statement = record(value)
    return { id: text(statement.id ?? statement.statement_id, `statement-${index + 1}`), text: text(statement.text ?? statement.statement), ...(Array.isArray(statement.options) ? { options: options(statement.options) } : {}) }
  }) : []
  const items = options(sourceContent.items ?? sourceContent.draggables ?? sourceContent.modules)
  const areasSource = sourceContent.answer_areas ?? sourceContent.targets
  const areas = Array.isArray(areasSource) ? areasSource.map((value, index) => {
    const area = record(value)
    const id = text(area.id ?? area.target_id, `area-${index + 1}`)
    return { id, text: text(area.text ?? area.label), ...(typeof area.x === 'number' ? { x: area.x } : {}), ...(typeof area.y === 'number' ? { y: area.y } : {}), ...(typeof area.width === 'number' ? { width: area.width } : {}), ...(typeof area.height === 'number' ? { height: area.height } : {}) }
  }) : []
  const workflowNodes = Array.isArray(sourceContent.workflow_nodes) ? sourceContent.workflow_nodes.map((value, index) => {
    const node = record(value)
    const positionValue = node.position
    const positionRecord = record(positionValue)
    const position = typeof positionValue === 'number' ? positionValue : typeof positionRecord.x === 'number' && typeof positionRecord.y === 'number' ? { x: positionRecord.x, y: positionRecord.y } : undefined
    return { id: text(node.id, `node-${index + 1}`), ...(typeof node.kind === 'string' ? { kind: node.kind } : {}), ...(typeof node.label === 'string' ? { label: node.label } : {}), ...(typeof node.text === 'string' ? { text: node.text } : {}), ...(position !== undefined ? { position } : {}), ...(typeof node.x === 'number' ? { x: node.x } : {}), ...(typeof node.y === 'number' ? { y: node.y } : {}), ...(typeof node.width === 'number' ? { width: node.width } : {}), ...(typeof node.height === 'number' ? { height: node.height } : {}) }
  }) : []
  const workflowSlots = workflowNodes.filter(node => node.kind === 'answer_slot').map((node, index) => ({
    id: node.id,
    text: node.label ?? node.text ?? `Module position ${index + 1}`,
    ...(typeof node.x === 'number' ? { x: node.x } : {}),
    ...(typeof node.y === 'number' ? { y: node.y } : {}),
    ...(typeof node.width === 'number' ? { width: node.width } : {}),
    ...(typeof node.height === 'number' ? { height: node.height } : {}),
  }))
  const connections = Array.isArray(sourceContent.connections) ? sourceContent.connections.map(value => record(value)).filter(edge => typeof edge.from === 'string' && typeof edge.to === 'string').map(edge => ({ from: edge.from as string, to: edge.to as string })) : []
  const hotspots = Array.isArray(sourceContent.hotspots) ? sourceContent.hotspots.map(value => record(value)).filter(hotspot => typeof hotspot.x === 'number' && typeof hotspot.y === 'number').map((hotspot, index) => ({ id: text(hotspot.id, `hotspot-${index + 1}`), label: text(hotspot.label), x: hotspot.x as number, y: hotspot.y as number, ...(typeof hotspot.width === 'number' ? { width: hotspot.width } : {}), ...(typeof hotspot.height === 'number' ? { height: hotspot.height } : {}) })) : []
  const dropdownSource = sourceContent.responses ?? sourceContent.blanks ?? sourceContent.dropdown_responses
  const dropdownResponses = Array.isArray(dropdownSource) ? dropdownSource.map((value, index) => {
    const response = record(value)
    return { id: text(response.id ?? response.blank_id, `response-${index + 1}`), ...(typeof response.text_before === 'string' ? { text_before: response.text_before } : {}), ...(typeof response.text_after === 'string' ? { text_after: response.text_after } : {}), options: options(response.options) }
  }) : []
  const bullets = raw.prompt_bullets ?? raw.bullets ?? sourceContent.prompt_bullets ?? sourceContent.bullets
  const caseStudy = raw.case_study ?? sourceContent.case_study
  const sourcePrompt = text(raw.prompt ?? raw.question)
  const prompt = sourcePrompt.replace(/\s*(?:Hot|Answer)\s+Area\s*:\s*(?:[a-f0-9]{32})?\s*$/i, '').trim()
  const content: PracticeQuestionContent = {
    ...(Number.isInteger(sourceContent.required_selections ?? sourceContent.selection_count) ? { required_selections: (sourceContent.required_selections ?? sourceContent.selection_count) as number } : {}),
    ...(statements.length ? { statements } : {}),
    ...(items.length ? { items } : {}),
    ...(Array.isArray(sourceContent.modules) && items.length ? { modules: items } : {}),
    ...(areas.length ? { answer_areas: areas } : {}),
    ...(workflowNodes.length ? { workflow_nodes: workflowNodes } : {}),
    ...(workflowNodes.length && items.length ? { modules: items } : {}),
    ...(connections.length ? { connections } : {}),
    ...(typeof sourceContent.workflow_width === 'number' ? { workflow_width: sourceContent.workflow_width } : {}),
    ...(typeof sourceContent.workflow_height === 'number' ? { workflow_height: sourceContent.workflow_height } : {}),
    ...(typeof sourceContent.reuse_rule === 'string' ? { reuse_rule: sourceContent.reuse_rule } : {}),
    ...(typeof sourceContent.reuse_items === 'boolean' ? { reuse_items: sourceContent.reuse_items } : {}),
    ...(typeof sourceContent.item_bank_label === 'string' ? { item_bank_label: sourceContent.item_bank_label } : {}),
    ...(typeof sourceContent.answer_area_label === 'string' ? { answer_area_label: sourceContent.answer_area_label } : {}),
    ...((normalizedType === 'matching' || normalizedType === 'match') ? { answer_mode: 'dropdown' as const } : typeof sourceContent.answer_mode === 'string' ? { answer_mode: sourceContent.answer_mode } : {}),
    ...(typeof sourceContent.text_before === 'string' ? { text_before: sourceContent.text_before } : {}),
    ...(dropdownResponses.length ? { dropdown_responses: dropdownResponses } : {}),
    ...(normalizedType === 'dropdown_completion' || sourceContent.inline_prompt === true ? { inline_prompt: true } : {}),
    ...(hotspots.length ? { hotspots } : {}),
    ...(mediaUrl(raw, sourceContent) ? { image: { url: mediaUrl(raw, sourceContent), alt: text(record(sourceContent.image).alt ?? record(Array.isArray(sourceContent.media) ? sourceContent.media[0] : sourceContent.media).alt) } } : {}),
  }
  const question: PracticeQuestion = {
    id: text(raw.id ?? raw.question_id),
    ...(typeof raw.position === 'number' ? { position: raw.position } : {}),
    ...(Number.isInteger(raw.source_question_number) ? { source_question_number: raw.source_question_number as number } : {}),
    ...(Number.isInteger(raw.source_page) ? { source_page: raw.source_page as number } : {}),
    prompt: prompt || sourcePrompt,
    ...(typeof raw.concept === 'string' ? { concept: raw.concept } : {}),
    ...(typeof raw.difficulty === 'string' || raw.difficulty === null ? { difficulty: raw.difficulty as string | null } : {}),
    ...(typeof raw.source === 'string' || raw.source && typeof raw.source === 'object' ? { source: raw.source as string | Record<string, unknown> } : {}),
    options: questionOptions,
    question_type: questionType,
    content,
    ...(typeof raw.instructions === 'string' ? { exam_instruction: raw.instructions } : {}),
    ...(typeof raw.note === 'string' ? { exam_note: raw.note } : {}),
    ...(Array.isArray(bullets) ? { prompt_bullets: bullets.filter((item): item is string => typeof item === 'string') } : {}),
    ...(caseStudy ? { case_study: typeof caseStudy === 'string' ? caseStudy : { title: text(record(caseStudy).title), content: text(record(caseStudy).content ?? record(caseStudy).body) } } : {}),
    ...(typeof sourceContent.required_selections === 'number' ? { select_count: sourceContent.required_selections } : {}),
    ...(mediaUrl(raw, sourceContent) ? { image_url: mediaUrl(raw, sourceContent) } : {}),
    ...(typeof sourceContent.sentence_completion === 'string' ? { sentence_completion: sourceContent.sentence_completion } : {}),
    ...(statements.length ? { statements } : {}),
    ...(items.length ? { matching_items: items } : {}),
    ...(areas.length ? { match_targets: areas } : workflowSlots.length ? { match_targets: workflowSlots } : {}),
    ...(typeof sourceContent.diagram_url === 'string' ? { diagram_url: sourceContent.diagram_url } : {}),
    ...(hotspots.length ? { hotspots } : {}),
  }
  return { ...question, ...(!isQuestionRenderable(question) ? { unavailable_reason: unavailableQuestionReason(question) } : {}) }
}

export function rendererKind(question: PracticeQuestion): string {
  const type = String(question.question_type ?? question.interaction_type ?? question.type ?? '').toLowerCase().replace(/[ -]/g, '_')
  if (type === 'yes_no_statements') return 'yes_no_statements'
  if (type === 'dropdown') return 'dropdown'
  if (type === 'drag_drop_match') return 'drag_drop_match'
  if (type === 'drag_drop_workflow') return 'drag_drop_workflow'
  if (type === 'image_choice') return 'image_choice'
  if (type === 'hotspot') return 'hotspot'
  if (type === 'multiple_select') return 'multiple_select'
  if (type === 'single_choice') return 'single_choice'
  if (type === 'case_study') return 'single_choice'
  return type
}

export function isInlineDropdown(question: PracticeQuestion): boolean {
  if (rendererKind(question) !== 'dropdown' || question.question_html) return false
  const responses = question.content?.dropdown_responses ?? []
  if (!responses.length || responses.some(response => !response.options.length)) return false
  if (question.content?.inline_prompt && /\{blank\d+\}/i.test(question.prompt)) return true

  const [response, second] = responses
  const normalize = (value?: string) => value?.trim().replace(/\s+/g, ' ') ?? ''
  const prompt = normalize(question.prompt)
  const intro = normalize(question.content?.text_before)
  // Older banks repeat a sentence stem as the label of its single blank.
  return !second && Boolean(prompt) && normalize(response.text_before) === prompt && (!intro || intro === prompt)
}

/** Reflow PDF-extracted lines into readable paragraphs while retaining notes and bullet lists. */
export function formatExamPrompt(prompt: string): ExamPromptBlock[] {
  const blocks: ExamPromptBlock[] = []
  let paragraph: string[] = []
  let bullets: string[] = []
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
    paragraph = []
  }
  const flushBullets = () => {
    if (bullets.length) blocks.push({ kind: 'bullets', items: bullets })
    bullets = []
  }
  for (const rawLine of prompt.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) { flushParagraph(); flushBullets(); continue }
    const note = line.match(/^NOTE\s*:\s*(.*)$/i)
    if (note) {
      flushParagraph(); flushBullets()
      blocks.push({ kind: 'note', text: note[1] })
      continue
    }
    const bullet = line.match(/^[•‣▪◦*-]\s+(.*)$/)
    if (bullet) {
      flushParagraph()
      bullets.push(bullet[1])
      continue
    }
    flushBullets()
    paragraph.push(line)
  }
  flushParagraph(); flushBullets()
  return blocks
}

export function isQuestionRenderable(question: PracticeQuestion): boolean {
  const type = rendererKind(question)
  const content = question.content ?? {}
  if (!question.id || (!question.prompt && !question.question_html)) return false
  if (question.question_html) return true
  if (type === 'single_choice') return question.options.length > 0
  if (type === 'multiple_select') return question.options.length > 0 && (content.required_selections === undefined || content.required_selections > 0)
  if (type === 'dropdown') {
    const responses = content.dropdown_responses ?? []
    return responses.length > 0 && responses.every(response => response.options.length > 0)
  }
  if (type === 'image_choice') return question.options.length > 0 && Boolean(question.image_url)
  if (type === 'yes_no_statements') return Boolean(content.statements?.length) && (content.statements ?? []).every(statement => statement.text.length > 0)
  if (type === 'drag_drop_match' || type === 'drag_drop') return Boolean((content.items?.length || question.matching_items?.length) && (content.answer_areas?.length || question.match_targets?.length))
  if (type === 'drag_drop_workflow') return Boolean(content.modules?.length && content.workflow_nodes?.some(node => node.kind === 'answer_slot'))
  if (type === 'hotspot') return Boolean(question.image_url && content.hotspots?.length || question.statements?.length || question.sentence_completion)
  return false
}

export function unavailableQuestionReason(question: PracticeQuestion): string {
  const type = rendererKind(question)
  if (type === 'image_choice' && !question.image_url) return 'The image for this question is not available yet.'
  if (type === 'drag_drop_workflow' || type === 'drag_drop_match') return 'The question’s matching or workflow answer area is incomplete.'
  if (type === 'yes_no_statements') return 'The statement answer area is incomplete.'
  if (type === 'hotspot') return 'The image or selectable regions for this question are not available yet.'
  if (type === 'single_choice' || type === 'multiple_select') return 'The answer choices for this question are not available yet.'
  return 'This question format is not available yet.'
}

export function nextBankOffset(pagination: unknown, currentOffset: number, requestedLimit: number, receivedCount: number): number | null {
  const page = record(pagination)
  const next = page.next_offset
  if (typeof next === 'number' && Number.isInteger(next) && next > currentOffset) return next
  if (next === null) return null
  if (page.has_more === false) return null
  const limit = typeof page.limit === 'number' && page.limit > 0 ? page.limit : requestedLimit
  const offset = typeof page.offset === 'number' ? page.offset : currentOffset
  if (typeof page.total === 'number') return offset + receivedCount < page.total ? offset + limit : null
  return receivedCount >= limit ? offset + limit : null
}
