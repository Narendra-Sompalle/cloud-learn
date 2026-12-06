import { useEffect, useRef, useState } from 'react'
import { Award, BookOpen, CheckCircle2 } from 'lucide-react'
import { apiRequest } from './api'
import { certificateFromFinalExam } from './service'
import CertificateShare from './CertificateShare'
import CertificateArtwork, { CertificateDownload } from './CertificateArtwork'
import type { CertificateApi, Certification, CourseCertificate } from './types'

export default function CourseCompletionScreen({ learnerId, path, certificate, onIssued, onView, onRead }: {
  learnerId: string; path: Certification; certificate?: CourseCertificate;
  onIssued: (certificate: CourseCertificate) => void; onView: () => void; onRead: () => void;
}) {
  const [saved, setSaved] = useState(certificate)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const issued = useRef(onIssued); issued.current = onIssued
  useEffect(() => {
    if (certificate) { setSaved(certificate); return }
    let active = true
    const controller = new AbortController()
    setError('')
    void apiRequest<CertificateApi>(`/api/v1/learners/${encodeURIComponent(learnerId)}/paths/${encodeURIComponent(path.id)}/completion`,
      { method: 'POST', signal: controller.signal }).then(value => {
        if (!active) return
        const result = certificateFromFinalExam(value, learnerId)
        setSaved(result); issued.current(result)
      }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Could not prepare your certificate. Please try again.') })
    return () => { active = false; controller.abort() }
  }, [learnerId, path.id, certificate, retry])
  return <section className="course-finished" aria-label="Course completion">
    <div className="page-heading"><span className="course-completed-badge"><CheckCircle2 size={16}/>{saved ? 'Completed' : 'Checking completion'}</span><h1>{saved ? 'Congratulations, course complete!' : 'Preparing your course certificate'}</h1><p>{saved ? `You passed the required topic quizzes for ${path.name}.` : 'We’re checking your saved topic quiz results.'}</p></div>
    {!saved ? error ? <div className="feature-card" role="alert"><p>{error}</p><button className="button primary" onClick={() => setRetry(value => value + 1)}>Try preparing certificate again</button></div> : <div className="feature-card" role="status">Preparing your certificate…</div> : <>
      <CertificateArtwork learnerId={learnerId} certificate={saved}/>
      <div className="course-completion-actions"><button className="button primary" onClick={onView}><Award size={16}/>View certificate in Profile</button><CertificateDownload learnerId={learnerId} certificate={saved}/><button className="button subtle-button" onClick={onRead}><BookOpen size={16}/>Read course again</button><small>Your certificate is saved in your Profile.</small></div>
      <CertificateShare key={saved.id} learnerId={learnerId} certificate={saved}/>
    </>}
  </section>
}
