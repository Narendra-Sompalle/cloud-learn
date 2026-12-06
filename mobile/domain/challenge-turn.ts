import type { QuestionResponse } from './assessment-types'
export const CHALLENGE_QUESTION_MS = 10_000
export type ChallengeTurn = { index: number; deadline: number }
type Draft = { signature: string; clock: ChallengeTurn; answers: Record<string, QuestionResponse> }
let owner: string | undefined
const drafts = new Map<string, Draft>()
/** Continue elapsed wall time after backgrounding, including missed questions. */
export function elapsedChallengeTurn(clock: ChallengeTurn, now: number, total: number): ChallengeTurn {
  if (clock.index >= total || now < clock.deadline) return clock
  const steps = Math.min(total - clock.index, Math.floor((now - clock.deadline) / CHALLENGE_QUESTION_MS) + 1)
  return { index: clock.index + steps, deadline: clock.deadline + steps * CHALLENGE_QUESTION_MS }
}
/** Session memory only; the backend still needs non-live deadline enforcement. */
export function restoreChallengeTurn(learner: string, id: string, signature: string, now: number): Draft {
  if (owner !== learner) { drafts.clear(); owner = learner }
  const previous = drafts.get(id)
  if (previous?.signature === signature) return previous
  const draft = { signature, clock: { index: 0, deadline: now + CHALLENGE_QUESTION_MS }, answers: {} }
  saveChallengeTurn(learner, id, draft); return draft
}
export function saveChallengeTurn(learner: string, id: string, draft: Draft) {
  if (owner !== learner) { drafts.clear(); owner = learner }
  if (drafts.size >= 50 && !drafts.has(id)) drafts.delete(drafts.keys().next().value!)
  drafts.set(id, draft)
}
export function clearChallengeTurn(learner: string, id: string) { if (owner === learner) drafts.delete(id) }
