import type { Certification, Topic } from './types'

export type OfflineLesson = {
  key: string; learnerId: string; pathId: string; pathName: string; topicId: string
  title: string; duration: string; summary: string; example: string; keyTerms: string[]
  publishedHtml: string; publishedText: string; savedAt: string; updatedAt: string; stale: boolean; sizeBytes: number
}
const DB_NAME = 'cloudpath-offline-lessons'
const STORE = 'lessons'
const openDb = () => new Promise<IDBDatabase>((resolve, reject) => {
  if (!('indexedDB' in window)) { reject(new Error('This browser does not support offline lesson storage.')); return }
  const request = indexedDB.open(DB_NAME, 1)
  request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' })
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error ?? new Error('Offline storage could not be opened.'))
})
const transact = async <T,>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) => {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      let result: T
      transaction.oncomplete = () => resolve(result)
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('Offline content could not be saved. Check the available storage on this device.'))
      const request = run(transaction.objectStore(STORE))
      request.onsuccess = () => { result = request.result }
      request.onerror = () => reject(request.error ?? new Error('Offline storage is unavailable.'))
    })
  } finally { db.close() }
}
const recordKey = (learnerId: string, topicId: string) => `${learnerId}:${topicId}`
export const extractOfflineText = (html = '') => {
  if (typeof DOMParser === 'undefined') return html.replace(/<(script|style|iframe|form|button|svg|video|audio)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,style,iframe,form,button,svg,video,audio').forEach(node => node.remove())
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim()
}
export const safeOfflineLessonHtml = (html = '') => {
  if (typeof DOMParser === 'undefined') return html
    .replace(/<(script|iframe|form|button|input|select|textarea|video|audio|source|object|embed)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<(script|iframe|form|button|input|select|textarea|video|audio|source|object|embed)\b[^>]*\/?\s*>/gi, ' ')
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script,iframe,form,button,input,select,textarea,video,audio,source,object,embed,link[rel="stylesheet"],meta[http-equiv="refresh"]').forEach(node => node.remove())
  for (const element of doc.querySelectorAll('*')) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase()
      const value = attribute.value.trim()
      if (name.startsWith('on') || name === 'srcdoc') element.removeAttribute(attribute.name)
      else if (['href', 'src', 'xlink:href'].includes(name) && /^\s*javascript:/i.test(value)) element.removeAttribute(attribute.name)
      else if (name === 'style' && /url\s*\(|@import|expression\s*\(/i.test(value)) element.removeAttribute(attribute.name)
    }
  }
  return doc.documentElement.outerHTML
}
export function makeOfflineLesson(learnerId: string, path: Certification, topic: Topic, previous?: OfflineLesson): OfflineLesson {
  const content = {
    learnerId, pathId: path.id, pathName: path.name, topicId: topic.id, title: topic.title,
    duration: topic.duration, summary: topic.summary, example: topic.example,
    keyTerms: topic.keyTerms, publishedHtml: safeOfflineLessonHtml(topic.contentHtml), publishedText: extractOfflineText(topic.contentHtml),
  }
  const serialized = JSON.stringify(content)
  const previousContent = previous && { learnerId: previous.learnerId, pathId: previous.pathId, pathName: previous.pathName,
    topicId: previous.topicId, title: previous.title, duration: previous.duration, summary: previous.summary,
    example: previous.example, keyTerms: previous.keyTerms, publishedHtml: previous.publishedHtml, publishedText: previous.publishedText }
  const changed = !previous || JSON.stringify(content) !== JSON.stringify(previousContent)
  const now = new Date().toISOString()
  return { ...content, key: recordKey(learnerId, topic.id), savedAt: previous?.savedAt ?? now,
    updatedAt: changed ? now : previous!.updatedAt, stale: false, sizeBytes: new Blob([serialized]).size }
}
export async function listOfflineLessons(learnerId?: string): Promise<OfflineLesson[]> {
  const rows = await transact<OfflineLesson[]>('readonly', store => store.getAll())
  return (learnerId ? rows.filter(row => row.learnerId === learnerId) : rows).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}
export async function saveOfflineLesson(learnerId: string, path: Certification, topic: Topic): Promise<OfflineLesson> {
  const previous = (await listOfflineLessons(learnerId)).find(row => row.topicId === topic.id)
  const lesson = makeOfflineLesson(learnerId, path, topic, previous)
  await transact('readwrite', store => store.put(lesson))
  return lesson
}
export async function removeOfflineLesson(learnerId: string, topicId: string) { await transact('readwrite', store => store.delete(recordKey(learnerId, topicId))) }
export async function clearOfflineLessons(learnerId: string) {
  const rows = await listOfflineLessons(learnerId)
  await Promise.all(rows.map(row => removeOfflineLesson(learnerId, row.topicId)))
}
export async function refreshOfflineLessons(learnerId: string, catalog: Certification[]) {
  const saved = await listOfflineLessons(learnerId)
  for (const lesson of saved) {
    const path = catalog.find(item => item.id === lesson.pathId)
    const topic = path?.topics.find(item => item.id === lesson.topicId)
    if (!path || !topic) { await transact('readwrite', store => store.put({ ...lesson, stale: true })); continue }
    if (!topic.contentHtml?.trim() && (lesson.publishedText || lesson.publishedHtml)) {
      // A catalog summary or partial refresh must never erase the downloaded lesson.
      await transact('readwrite', store => store.put({ ...lesson, stale: true }))
      continue
    }
    await saveOfflineLesson(learnerId, path, topic)
  }
}
export async function markOfflineLessonsStale(learnerId: string) {
  const rows = await listOfflineLessons(learnerId)
  for (const row of rows) await transact('readwrite', store => store.put({ ...row, stale: true }))
}
