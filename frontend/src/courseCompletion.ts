import type { Certification, CourseCertificate, LearnerProgress } from './types'

export const earnedCertificate = (certificates: CourseCertificate[], pathId: string) =>
  certificates.find(certificate => certificate.pathId === pathId && certificate.status !== 'revoked')

export function hasCourseProgress(course: Certification, progress: LearnerProgress) {
  return course.topics.some(topic => {
    const status = progress.topicStatus[`${course.id}:${topic.id}`]
    return status === 'Learning' || status === 'Needs review' || status === 'Mastered'
  })
}

export function requiredLessonsComplete(course: Certification, progress: LearnerProgress) {
  const required = course.topics.filter(topic => topic.required !== false)
  return required.length > 0 && required.every(topic => progress.topicStatus[`${course.id}:${topic.id}`] === 'Mastered')
}

export const certificateShareFields = {
  learner_display_name: true, course_title: true, provider_name: true,
  certificate_number: true, issued_at: true, expires_at: true, score: true,
}

export function certificateShareRequest(certificateId: string, includeName: boolean) {
  return { certificate_id: certificateId, fields: { ...certificateShareFields, learner_display_name: includeName }, expires_at: null }
}

export function certificateShareUrl(value: string, origin: string) {
  const url = new URL(value, origin)
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('The certificate link is invalid.')
  return url.toString()
}

export function isPublicCertificateLink(value: string) {
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (url.protocol !== 'https:' || url.username || url.password || !host.includes('.')) return false
    if (host === 'localhost' || /\.(localhost|local|lan|test|invalid|example)$/.test(host)) return false
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host.includes(':')) return false
    return true
  } catch { return false }
}

export function certificatePostText(certificate: CourseCertificate, url?: string) {
  return `I completed ${certificate.courseName} on Cloud Learning!\nCertificate: ${certificate.certificateNumber}${url && isPublicCertificateLink(url) ? `\n${url}` : ''}`
}
