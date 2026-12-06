import { useEffect, useState } from 'react'
import { Copy, ExternalLink, Share2 } from 'lucide-react'
import { api } from './api'
import { certificatePostText, certificateShareRequest, certificateShareUrl, isPublicCertificateLink } from './courseCompletion'
import { certificateImage, copyCertificateImage, downloadCertificateImage } from './certificateImage'
import CertificatePostGuide, { type CertificatePlatform } from './CertificatePostGuide'
import type { CourseCertificate } from './types'
import './course-completion.css'

export default function CertificateShare({ learnerId, certificate }: { learnerId: string; certificate: CourseCertificate }) {
  const [includeName, setIncludeName] = useState(true)
  const [share, setShare] = useState<{ id: string; url: string } | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [imageError, setImageError] = useState('')
  const [retry, setRetry] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [destination, setDestination] = useState<CertificatePlatform | null>(null)
  useEffect(() => {
    if (certificate.status === 'revoked') return
    let active = true
    const controller = new AbortController()
    setFile(null); setImageError('')
    void certificateImage({ ...certificate, learnerId }, includeName, controller.signal).then(value => {
      if (active) setFile(value)
    }).catch(reason => { if (active) setImageError(reason instanceof Error ? reason.message : 'Could not prepare your certificate image.') })
    return () => { active = false; controller.abort() }
  }, [learnerId, certificate.id, certificate.status, includeName, retry])
  const caption = certificatePostText(certificate, share?.url)
  const publicLink = !!share && isPublicCertificateLink(share.url)
  const create = async () => {
    setBusy(true); setError(''); setStatus('')
    try {
      const result = await api.createProgressShare(learnerId, certificateShareRequest(certificate.id, includeName))
      setShare({ id: String(result.id), url: certificateShareUrl(String(result.page_url ?? `${result.url}/card`), window.location.origin) })
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not create your certificate link.') }
    finally { setBusy(false) }
  }
  const copy = async (text: string, message: string) => {
    try { await navigator.clipboard.writeText(text); setError(''); setStatus(message) }
    catch { setError('Clipboard access is unavailable. Select and copy the text shown here.') }
  }
  const download = (message = 'Certificate image download started. Find the PNG in your downloads and attach it to your post.') => {
    if (!file) return
    downloadCertificateImage(file); setError(''); setStatus(message)
  }
  const nativeShare = () => {
    if (!file) return
    setError(''); setStatus('')
    // Prepare the file before the click to preserve browser user activation.
    if (!navigator.share || !navigator.canShare?.({ files: [file] })) { download(); return }
    void navigator.share({ files: [file], title: `${certificate.courseName} certificate`, text: caption }).then(() => {
      setStatus('Certificate sent to your device’s share menu. Complete the post in your chosen app.')
    }).catch(reason => { if (reason?.name !== 'AbortError') setError('File sharing is unavailable. Download the certificate image and attach it instead.') })
  }
  const platform = (name: CertificatePlatform) => {
    if (!file) return
    setError(''); setStatus(''); setDestination(name)
  }
  const copyImage = async () => {
    if (!file) return
    try { await copyCertificateImage(file); setError(''); setStatus('Certificate image copied. Paste it into a photo-capable post editor, or attach the downloaded PNG.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not copy the certificate image. Download and attach it instead.') }
  }
  const revoke = async () => {
    if (!share) return
    setBusy(true); setError('')
    try { await api.deleteProgressShare(learnerId, share.id); setShare(null); setStatus('This share link has been revoked.') }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not revoke this link.') }
    finally { setBusy(false) }
  }
  return <section className="feature-card certificate-share" aria-label="Share certificate">
    <div className="feature-card-title"><span className="feature-icon"><Share2 size={17}/></span><div><h2>Share your certificate</h2><small>Share the certificate you earned for {certificate.courseName}.</small></div></div>
    {certificate.status === 'revoked' ? <p>This certificate has been revoked and cannot be shared.</p> : <>
      <label className="toggle-row"><span>Include my name on the shared certificate</span><input type="checkbox" checked={includeName} disabled={!!share} onChange={event => { setFile(null); setIncludeName(event.target.checked) }}/></label>
      {!file && !imageError && <p role="status">Preparing your certificate image…</p>}
      {imageError && <p className="feature-error" role="alert">{imageError}<button className="text-link" onClick={() => setRetry(value => value + 1)}>Retry image</button></p>}
      <div className="certificate-social-actions"><button className="button primary" disabled={!file} onClick={nativeShare}><Share2 size={14}/>Share certificate</button><button className="button subtle-button" disabled={!file} onClick={() => platform('LinkedIn')}>LinkedIn</button><button className="button subtle-button" disabled={!file} onClick={() => platform('Facebook')}>Facebook</button><button className="button subtle-button" disabled={!file} onClick={() => platform('Instagram')}>Instagram</button><button className="button subtle-button" disabled={!file} onClick={() => platform('SoloLearn')}>SoloLearn</button><button className="button subtle-button" disabled={!file} onClick={() => download()}>Download certificate image</button></div>
      {destination && file && <CertificatePostGuide platform={destination} courseName={certificate.courseName} file={file} onDownload={() => download()} onCopyImage={() => void copyImage()} onCopyCaption={() => void copy(caption, 'Caption copied. Paste it into your certificate post.')} onClose={() => setDestination(null)}/>}
      <label className="feature-field">Post caption<textarea className="certificate-share-caption" readOnly value={caption}/></label><button className="text-link" onClick={() => void copy(caption, 'Caption copied. Paste it into your certificate post.')}><Copy size={13}/>Copy caption</button>
      <p className="feature-body-copy">Image downloads match your certificate preview. Social platforms require you to finish posting in their app.</p>
      {!share ? <button className="button subtle-button" disabled={busy} onClick={() => void create()}>{busy ? 'Preparing link…' : 'Create certificate share link'}</button> : <div className="share-result">
        {!publicLink && <p className="feature-note">This link is local and cannot be previewed by LinkedIn or Facebook. Use the certificate image above to post.</p>}
        <a className="certificate-share-url" href={share.url} target="_blank" rel="noopener noreferrer">{share.url}<ExternalLink size={13}/></a>
        <div className="certificate-social-actions"><button className="button subtle-button" onClick={() => void copy(share.url, publicLink ? 'Certificate link copied.' : 'Local link copied. People on social media cannot open it; share the certificate image instead.')}><Copy size={13}/>Copy link</button><button className="text-link" disabled={busy} onClick={() => void revoke()}>{busy ? 'Revoking…' : 'Revoke link'}</button></div>
      </div>}
    </>}
    {status && <p className="feature-status" role="status">{status}</p>}{error && <p className="feature-error" role="alert">{error}</p>}
  </section>
}
