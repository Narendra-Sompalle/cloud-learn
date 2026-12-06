import { apiBlob } from './api'
import type { CourseCertificate } from './types'

export function certificateAssetPath(certificate: CourseCertificate, image = true, includeName = true) {
  const base = `/api/v1/learners/${encodeURIComponent(certificate.learnerId)}/certificates/${encodeURIComponent(certificate.id)}`
  return image ? `${base}/image.png?include_name=${includeName}` : `${base}/download`
}

export async function certificateImage(certificate: CourseCertificate, includeName: boolean, signal?: AbortSignal): Promise<File> {
  const blob = await apiBlob(certificateAssetPath(certificate, true, includeName), { signal })
  if (!blob.type.startsWith('image/png')) throw new Error('The API did not return a certificate image. Please try again.')
  return new File([blob], `${certificate.certificateNumber}.png`, { type: 'image/png' })
}

export function downloadCertificateImage(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a'); link.href = url; link.download = file.name
  document.body.appendChild(link); link.click(); link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function copyCertificateImage(file: File) {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    throw new Error('Image copying is unavailable in this browser. Download the image and attach the PNG instead.')
  }
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]) }
  catch { throw new Error('The browser blocked image copying. Download the image and attach the PNG instead.') }
}

export async function downloadCertificatePdf(certificate: CourseCertificate) {
  const blob = await apiBlob(certificateAssetPath(certificate, false))
  if (!blob.type.startsWith('application/pdf')) throw new Error('The API did not return a certificate PDF. Please try again.')
  downloadCertificateImage(new File([blob], `${certificate.certificateNumber}.pdf`, { type: 'application/pdf' }))
}
