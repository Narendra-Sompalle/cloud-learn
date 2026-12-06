import {
  Check,
  Clock3,
  Download,
  LoaderCircle,
} from 'lucide-react'
import { SpringButton } from './ui'

export default function LessonToolbar({
  duration,
  status,
  offlineSaved,
  offlineSaving,
  offlineUpdatedAt,
  offlineError,
  onSaveOffline,
}: {
  duration: string
  status: string
  offlineSaved: boolean
  offlineSaving: boolean
  offlineUpdatedAt: string | null
  offlineError: string
  onSaveOffline: () => void
}) {
  const saveLabel = offlineSaving
    ? 'Saving…'
    : offlineSaved
      ? 'Saved offline'
      : 'Save for offline'
  const savedDate =
    offlineSaved && offlineUpdatedAt
      ? ` · Updated ${new Date(offlineUpdatedAt).toLocaleDateString()}`
      : ''
  return (
    <div className="lesson-reader-tools">
      <div className="lesson-reader-meta">
        <span>
          <Clock3 size={14} />
          {duration} read
        </span>
        <span
          className={`lesson-reader-status ${status === 'Mastered' ? 'is-mastered' : ''}`}
        >
          <i aria-hidden="true" />
          {status}
        </span>
      </div>
      <div
        className="lesson-reader-actions"
        role="group"
        aria-label="Lesson actions"
      >
        <SpringButton
          className="lesson-reader-action"
          aria-label={saveLabel}
          title={`${saveLabel}${savedDate}`}
          disabled={offlineSaving}
          aria-busy={offlineSaving}
          onClick={onSaveOffline}
        >
          {offlineSaving ? (
            <LoaderCircle className="lesson-save-spinner" size={18} />
          ) : offlineSaved ? (
            <Check size={18} />
          ) : (
            <Download size={18} />
          )}
        </SpringButton>
        <span role="status" className="sr-only">
          {offlineSaving
            ? 'Saving lesson for offline access.'
            : offlineSaved
              ? `Lesson saved offline${savedDate}.`
              : ''}
        </span>
      </div>
      {offlineError && (
        <p className="lesson-reader-error" role="alert">
          {offlineError}
        </p>
      )}
    </div>
  )
}
