type LearningTopicInput = {
  topic_id?: string
  topic_title: string
  title: string
  slug: string
  summary: string
  duration_minutes: number
}
type QuizQuestionInput = { question_id?: string; topic_title: string; quiz_id?: string; prompt: string; concept: string; explanation: string; options: string[]; answer: number }
type PracticeQuestionInput = { question_id?: string; prompt: string; concept: string; domain?: string; difficulty: string; question_type: string; options: string[]; answers: number[]; topic_title: string; source_page: string; source_question_number?: number; instructions?: string | null; note?: string | null; explanation?: string | null; content?: Record<string, unknown>; question_html?: string; answer_key?: Record<string, unknown>; answer_key_text?: string; needs_manual_review?: boolean }
export type OnboardingPayloadInput = {
  id: string
  provider_id: string
  journey_step_id?: string
  name: string
  exam_code: string
  area: string
  level: string
  url: string
  prerequisite_id: string
  path_id: string
  learning_topics: LearningTopicInput[]
  quiz_questions: QuizQuestionInput[]
  exam_id: string
  question_set_id?: string
  practice_version?: number
  replace_related_content?: boolean
  exam_questions: PracticeQuestionInput[]
}

export function validateLessonQuizQuestions(questions: QuizQuestionInput[], quizIdsByTopic: Record<string, string[]>) {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  return questions.every(question => {
    const nonEmptyOptions = question.options.map(option => option.trim()).filter(Boolean)
    const availableQuizIds = quizIdsByTopic[question.topic_title] ?? []
    const quizIsValid = availableQuizIds.length === 0
      ? !question.quiz_id
      : availableQuizIds.length === 1
        ? (!question.quiz_id || (uuidPattern.test(question.quiz_id) && question.quiz_id === availableQuizIds[0]))
        : !!question.quiz_id && uuidPattern.test(question.quiz_id) && availableQuizIds.includes(question.quiz_id)
    return !!question.topic_title.trim() && quizIsValid &&
      !!question.prompt.trim() && !!question.concept.trim() && !!question.explanation.trim() && nonEmptyOptions.length >= 2 && !!question.options[question.answer]?.trim()
  })
}

const record = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {}
const nonEmptyRows = (value: unknown) => Array.isArray(value) ? value.filter(row => row && typeof row === 'object' && String(row.id ?? '').trim() && String(row.text ?? row.label ?? '').trim()) : []
const answerKeyFor = (question: PracticeQuestionInput) => {
  if (question.answer_key && typeof question.answer_key === 'object') return question.answer_key
  try { return JSON.parse(question.answer_key_text || '{}') as Record<string, unknown> } catch { return {} }
}

/** Last line of defense: incomplete questions never enter the published practice bank. */
export function isPracticeQuestionReadyForBank(question: PracticeQuestionInput) {
  if (question.needs_manual_review || !question.prompt.trim() || !question.concept.trim() || !['easy', 'medium', 'hard'].includes(question.difficulty)) return false
  const content = record(question.content)
  const key = answerKeyFor(question)
  const type = question.question_type === 'dropdown_completion' ? 'dropdown' : question.question_type
  if (question.question_html?.trim()) return Object.keys(key).length > 0
  if (['single_choice', 'multiple_select', 'image_choice'].includes(type)) {
    const options = question.options.map((text, index) => ({ id: `choice-${index + 1}`, text: text.trim() })).filter(option => option.text)
    const validAnswers = question.answers.filter(index => Number.isInteger(index) && !!question.options[index]?.trim())
    return options.length >= 2 && new Set(options.map(option => option.text)).size === options.length && validAnswers.length > 0 &&
      (type === 'multiple_select' || validAnswers.length === 1) && (type !== 'image_choice' || !!content.image)
  }
  if (type === 'yes_no_statements') {
    const statements = nonEmptyRows(content.statements)
    const responses = record(key.responses)
    return statements.length > 0 && new Set(statements.map(row => row.id)).size === statements.length &&
      Object.keys(responses).length === statements.length && statements.every(row => ['yes', 'no'].includes(String(responses[row.id] ?? '').toLowerCase()))
  }
  if (type === 'dropdown') {
    const blanks = Array.isArray(content.responses) ? content.responses : Array.isArray(content.blanks) ? content.blanks : []
    const responses = record(key.responses)
    return blanks.length > 0 && blanks.every(blank => {
      const id = String(blank?.id ?? blank?.blank_id ?? '')
      const options = nonEmptyRows(blank?.options)
      return id && options.length >= 2 && options.some(option => String(option.id) === String(responses[id]))
    }) && Object.keys(responses).length === blanks.length
  }
  if (type === 'drag_drop_match') {
    const items = nonEmptyRows(content.items ?? content.draggables)
    const targets = nonEmptyRows(content.answer_areas ?? content.targets)
    const matches = record(key.matches ?? key.responses)
    return items.length > 0 && targets.length > 0 && Object.keys(matches).length === targets.length &&
      targets.every(target => items.some(item => String(item.id) === String(matches[target.id])))
  }
  if (type === 'hotspot') {
    const hasVisual = !!content.image && Array.isArray(content.hotspots) && content.hotspots.length > 0
    const statements = nonEmptyRows(content.statements)
    const responses = record(key.responses)
    const hasTextInteraction = statements.length > 0 && Object.keys(responses).length === statements.length
    return (hasVisual || hasTextInteraction) && Object.keys(key).length > 0
  }
  if (type === 'drag_drop_workflow') {
    const nodes = Array.isArray(content.workflow_nodes) ? content.workflow_nodes : []
    const slots = nodes.filter(node => node?.kind === 'answer_slot')
    const responses = record(key.responses ?? key.matches)
    return nodes.length > 0 && slots.length > 0 && slots.every(slot => responses[slot.id] !== undefined)
  }
  return false
}

export function buildCertificateOnboardingMetadata(draft: OnboardingPayloadInput) {
  return {
    certificate: {
      provider_id: draft.provider_id,
      name: draft.name.trim(),
      code: draft.exam_code.trim() || null,
      area: draft.area.trim(),
      level: draft.level.trim(),
      url: draft.url.trim() || null,
    },
    ...(draft.journey_step_id ? { journey_step_id: draft.journey_step_id } : {}),
    ...(draft.replace_related_content ? { replace_related_content: true } : {}),
    ...(!draft.id || draft.prerequisite_id ? { prerequisite_credential_id: draft.prerequisite_id || null } : {}),
    ...(!draft.id || draft.path_id ? { course_path_id: draft.path_id || null } : {}),
    ...(draft.learning_topics.length ? {
      learning_topics: draft.learning_topics.map((source, index) => ({
        topic_title: source.topic_title.trim(),
        ...(source.topic_id ? { topic_id: source.topic_id } : {}),
        title: source.title.trim(),
        slug: source.slug.trim(),
        file_part: `html_${index}`,
        summary: source.summary.trim() || `An introduction to ${source.topic_title.trim()}.`,
        duration_minutes: Number(source.duration_minutes) || 10,
      })),
    } : draft.id ? { learning_topics: [] } : {}),
    ...(draft.quiz_questions.length ? {
      quiz_questions: draft.quiz_questions.map(question => ({
        topic_title: question.topic_title,
        ...(question.question_id ? { question_id: question.question_id } : {}),
        ...(question.quiz_id ? { quiz_id: question.quiz_id } : {}),
        prompt: question.prompt.trim(),
        concept: question.concept.trim(),
        explanation: question.explanation.trim(),
        options: question.options.map((text, index) => ({ text: text.trim(), is_correct: index === question.answer })).filter(option => option.text),
      })),
    } : draft.id ? { quiz_questions: [] } : {}),
    ...(draft.exam_questions.length || draft.id ? {
      practice_bank: {
        ...(draft.question_set_id ? { question_set_id: draft.question_set_id } : {}),
        exam_id: draft.exam_id || null,
        version: draft.practice_version || 1,
        questions: draft.exam_questions.filter(isPracticeQuestionReadyForBank).map(question => {
          if (['yes_no_statements', 'dropdown', 'hotspot', 'drag_drop_match', 'drag_drop_workflow'].includes(question.question_type)) return {
            ...(question.question_id ? { question_id: question.question_id } : {}),
            ...(question.topic_title.trim() ? { topic_title: question.topic_title.trim() } : {}),
            question_type: question.question_type,
            prompt: question.prompt.trim(),
            concept: question.concept.trim() || 'General',
            ...(question.domain?.trim() ? { domain: question.domain.trim() } : {}),
            difficulty: question.difficulty || 'medium',
            content: question.content ?? {},
            answer_key: question.answer_key ?? (() => { try { return JSON.parse(question.answer_key_text || '{}') } catch { return {} } })(),
            ...(question.instructions ? { instructions: question.instructions } : {}),
            ...(question.note ? { note: question.note } : {}),
            ...(question.explanation ? { explanation: question.explanation } : {}),
            ...(question.source_page ? { source_page: Number(question.source_page) } : {}),
            ...(question.source_question_number ? { source_question_number: Number(question.source_question_number) } : {}),
          }
          if (question.question_html?.trim()) return {
            ...(question.question_id ? { question_id: question.question_id } : {}),
            ...(question.topic_title.trim() ? { topic_title: question.topic_title.trim() } : {}),
            question_type: question.question_type,
            question_html: question.question_html,
            answer_key: question.answer_key ?? (() => { try { return JSON.parse(question.answer_key_text || '{}') } catch { return {} } })(),
            prompt: question.prompt.trim(),
            concept: question.concept.trim() || 'General',
            ...(question.domain?.trim() ? { domain: question.domain.trim() } : {}),
            difficulty: question.difficulty || 'medium',
            ...(question.explanation ? { explanation: question.explanation } : {}),
            ...(question.source_page ? { source_page: Number(question.source_page) } : {}),
            ...(question.source_question_number ? { source_question_number: Number(question.source_question_number) } : {}),
          }
          const rows = question.options.map((label, index) => ({ label: label.trim(), index })).filter(option => option.label)
          const options = rows.map((option, index) => ({ id: `choice-${index + 1}`, label: option.label, choice_label: String.fromCharCode(65 + index), position: index }))
          const answerKeys = question.answers.map(answer => options[rows.findIndex(option => option.index === answer)]?.id).filter(Boolean)
          return {
            ...(question.question_id ? { question_id: question.question_id } : {}),
            ...(question.topic_title.trim() ? { topic_title: question.topic_title.trim() } : {}),
            question_type: question.question_type === 'multiple_choice' ? 'multiple_select' : question.question_type,
            prompt: question.prompt.trim(),
            concept: question.concept.trim(),
            ...(question.domain?.trim() ? { domain: question.domain.trim() } : {}),
            difficulty: question.difficulty,
            options,
            answer_key: question.question_type === 'multiple_select' ? answerKeys : answerKeys[0],
            content: question.content ?? {},
            ...(question.instructions ? { instructions: question.instructions } : {}),
            ...(question.note ? { note: question.note } : {}),
            ...(question.explanation ? { explanation: question.explanation } : {}),
            ...(question.source_page ? { source_page: Number(question.source_page) } : {}),
            ...(question.source_question_number ? { source_question_number: Number(question.source_question_number) } : {}),
          }
        }),
      },
    } : {}),
  }
}
