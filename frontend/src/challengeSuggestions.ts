import { challengeApi, type ChallengePerson } from './challengeApi'

export const SUGGESTION_DELAY_MS = 450
type Search = (courseId: string, name: string, signal?: AbortSignal) => Promise<ChallengePerson[]>
type Scheduler = { setTimeout: (callback: () => void, ms: number) => unknown; clearTimeout: (timer: any) => void }

export function scheduleLearnerSuggestions(courseId: string, name: string, callbacks: {
  results: (people: ChallengePerson[]) => void; error: (error: unknown) => void; settled: () => void
}, search: Search = challengeApi.search, scheduler: Scheduler = globalThis) {
  if (!courseId || name.trim().length < 2) { callbacks.results([]); callbacks.settled(); return () => {} }
  let live = true
  const controller = new AbortController()
  const timer = scheduler.setTimeout(() => {
    void search(courseId, name.trim(), controller.signal).then(items => { if (live) callbacks.results(items) })
      .catch(error => { if (live && !controller.signal.aborted) callbacks.error(error) })
      .finally(() => { if (live) callbacks.settled() })
  }, SUGGESTION_DELAY_MS)
  return () => { live = false; scheduler.clearTimeout(timer); controller.abort() }
}
