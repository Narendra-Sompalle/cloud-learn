import { useState } from 'react'
import { certificateAssetPath, downloadCertificatePdf } from './certificateImage'
import { certificateDownloadUrl } from './service'
import type { CourseCertificate } from './types'
import './course-completion.css'

export default function CertificateArtwork({ certificate, learnerId }: { certificate: CourseCertificate; learnerId: string }) {
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  const path = certificateAssetPath({ ...certificate, learnerId })
  const src = `${typeof window === 'undefined' ? path : certificateDownloadUrl(path)}&v=${retry}`
  return <figure id={`course-certificate-${certificate.id}`} className="certificate-artwork">
    <img src={src} width={1200} height={860} onError={() => setError(true)} onLoad={() => setError(false)} alt={`Certificate of Achievement for ${certificate.learnerName}: ${certificate.courseName}. Certificate ID ${certificate.certificateNumber}.`}/>
    <figcaption className="sr-only">{certificate.learnerName} completed {certificate.courseName}. {certificate.certificateNumber}. Issued {certificate.issuedAt}. Valid through {certificate.expiresAt}. {certificate.score}/{certificate.totalQuestions}.</figcaption>
    {error && <div role="alert"><p>The certificate preview could not load.</p><button className="button subtle-button" onClick={() => { setError(false); setRetry(value => value + 1) }}>Retry preview</button></div>}
  </figure>
}

export function CertificateDownload({ certificate, learnerId }: { certificate: CourseCertificate; learnerId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const download = async () => {
    setBusy(true); setError('')
    try { await downloadCertificatePdf({ ...certificate, learnerId }) }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not download your certificate.') }
    finally { setBusy(false) }
  }
  return <span><button className="button subtle-button" disabled={busy || certificate.status === 'revoked'} onClick={() => void download()}>{busy ? 'Downloading…' : 'Download PDF'}</button>{error && <span className="feature-error" role="alert">{error}</span>}</span>
}
