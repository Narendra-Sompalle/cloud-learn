import PageIntro from './adventure/PageIntro'
import { useEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowLeft, BookOpen, Download, Trash2, WifiOff } from 'lucide-react'
import { listOfflineLessons, removeOfflineLesson, type OfflineLesson } from './offlineLessons'
import { safeLessonPreviewDocument } from './safeHtml'
import './learner-review.css'

const formatBytes = (bytes: number) => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`
export function DeviceLessonLibrary({ learnerId, onSignIn, onRemoved }: { learnerId: string; onSignIn: () => void; onRemoved?: () => void }) {
  return <div className="device-offline-shell"><header className="device-offline-header"><button className="back-link" onClick={onSignIn}><ArrowLeft size={15}/>Back to sign in</button><p>Saved lessons stay on this browser until you remove them. You’re signed out.</p></header><OfflineLessons learnerId={learnerId} onRemoved={onRemoved}/></div>
}
export default function OfflineLessons({ learnerId, initialTopicId, onOpenTopic, onRemoved, onReadingChange }: { learnerId: string; initialTopicId?: string; onOpenTopic?: (pathId: string, topicId: string) => void; onRemoved?: () => void; onReadingChange?: (topicId: string | null) => void }) {
  const [items, setItems] = useState<OfflineLesson[]>([])
  const [active, setActive] = useState<OfflineLesson | null>(null)
  useEffect(() => {
    onReadingChange?.(active?.topicId ?? null)
    return () => onReadingChange?.(null)
  }, [active?.topicId, onReadingChange])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(true)
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine)
  const [frameHeight, setFrameHeight] = useState(760)
  const [frameToken] = useState(() => `offline-${Math.random().toString(36).slice(2)}`)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const refresh = async () => { setLoading(true); try { const rows = await listOfflineLessons(learnerId); setItems(rows); setActive(rows.find(row => row.topicId === initialTopicId) ?? null); setError('') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Saved lessons could not be opened.') } finally { setLoading(false) } }
  useEffect(() => { setFrameHeight(760) }, [active?.topicId])
  useEffect(() => { void refresh(); const update = () => setOnline(navigator.onLine); window.addEventListener('online', update); window.addEventListener('offline', update); return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) } }, [learnerId, initialTopicId])
  useEffect(() => {
    const onFrameMessage = (event: MessageEvent) => {
      const message = event.data as { type?: string; token?: string; height?: number } | null
      if (event.source !== frameRef.current?.contentWindow || message?.type !== 'cloudpath:lesson-height' || message.token !== frameToken || !Number.isFinite(message.height)) return
      setFrameHeight(Math.min(100000, Math.max(400, Math.ceil(message.height as number))))
    }
    window.addEventListener('message', onFrameMessage)
    return () => window.removeEventListener('message', onFrameMessage)
  }, [frameToken])
  const remove = async (item: OfflineLesson) => { setBusy(item.topicId); try { await removeOfflineLesson(learnerId, item.topicId); setItems(current => current.filter(row => row.topicId !== item.topicId)); if (active?.topicId === item.topicId) setActive(null); onRemoved?.() } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not remove this saved lesson.') } finally { setBusy('') } }
  if (active) return <main className="learner-feature-page offline-reader"><button className="back-link" onClick={() => setActive(null)}><ArrowLeft size={15}/>Saved lessons</button><div className="offline-reader-status"><WifiOff size={16}/>{active.stale ? 'Saved copy may be out of date' : 'Saved for offline access'} · Updated {new Date(active.updatedAt).toLocaleString()}</div><div className="eyebrow spaced">{active.pathName}</div><h1>{active.title}</h1><p className="offline-reader-summary">{active.summary}</p>{active.publishedHtml ? <article className="offline-rich-card"><iframe ref={frameRef} className="offline-rich-frame" title={`${active.title} saved lesson`} sandbox="allow-scripts allow-popups" style={{ height: frameHeight, width: '100%', border: 0, display: 'block' }} onLoad={() => frameRef.current?.contentWindow?.postMessage({ type: 'cloudpath:lesson-height-request', token: frameToken }, '*')} srcDoc={safeLessonPreviewDocument(active.publishedHtml, frameToken)}/></article> : active.publishedText && <article className="offline-rich-card offline-rich-fallback">{active.publishedText}</article>}<div className="lesson-section"><h2>What you’ll learn</h2><p>{active.summary}</p>{active.example && <div className="callout"><p>{active.example}</p></div>}</div>{active.keyTerms.length > 0 && <div className="lesson-section"><h2>Key terms</h2><ul>{active.keyTerms.map(term => <li key={term}>{term}</li>)}</ul></div>}<p className="feature-note">Saved lessons include published text and images. Quizzes, exams, and linked media need an internet connection.</p></main>
  return <main className="learner-feature-page"><PageIntro compact eyebrow="STUDY WITHOUT A CONNECTION" title="Saved lessons" description="Lessons saved on this device remain available after signing out." icon={Download}/>
    {!online && <p className="offline-reader-status"><WifiOff size={16}/>You’re offline. These saved lessons are available on this device.</p>}
    {error && <div className="feature-error" role="alert"><AlertCircle size={17}/>{error}<button className="button subtle-button" onClick={() => void refresh()}>Try again</button></div>}
    {loading ? <p className="feature-note" role="status">Loading saved lessons…</p> : !error && items.length === 0 ? <section className="feature-card feature-empty"><Download size={23}/><h2>No lessons saved yet</h2><p>Open a lesson while online and choose “Save for offline” to keep its text on this device.</p></section> : <div className="offline-lesson-list">{items.map(item => <article className="feature-card offline-lesson-row" key={item.key}><button className="offline-open" onClick={() => onOpenTopic ? onOpenTopic(item.pathId, item.topicId) : setActive(item)}><span className="feature-icon"><BookOpen size={18}/></span><span><b>{item.title}</b><small>{item.pathName} · {formatBytes(item.sizeBytes)} · Updated {new Date(item.updatedAt).toLocaleDateString()}</small>{item.stale && <em>Refresh unavailable · saved copy may be out of date</em>}</span></button><button className="icon-button" aria-label={`Remove ${item.title} from offline lessons`} disabled={busy === item.topicId} onClick={() => void remove(item)}><Trash2 size={17}/></button></article>)}</div>}
  </main>
}
