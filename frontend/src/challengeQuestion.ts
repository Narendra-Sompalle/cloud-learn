import { normalizeBankQuestion } from './questionBank'

/** Presentation only: saved question IDs, answers and scoring remain unchanged. */
export function normalizeChallengeQuestion(raw: Parameters<typeof normalizeBankQuestion>[0]) {
  const question = normalizeBankQuestion(raw)
  const html = raw && typeof raw === 'object' && 'question_html' in raw && typeof raw.question_html === 'string' ? raw.question_html : undefined
  return { ...question,
    prompt: question.prompt.replace(/\s+(NOTE\s*:)/g, '\n\n$1').replace(/\s+(Instructions\s*:)/g, '\n\n$1').trim(),
    ...(html ? { question_html: html } : {}),
  }
}
