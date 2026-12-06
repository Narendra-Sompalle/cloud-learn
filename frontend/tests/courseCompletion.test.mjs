import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
after(async () => vite.close())
const { Catalog, PathView, CourseCertificateViewer } = await vite.ssrLoadModule('/src/App.tsx')
const { requiredLessonsComplete, earnedCertificate, certificateShareRequest, certificateShareUrl, isPublicCertificateLink, certificatePostText } = await vite.ssrLoadModule('/src/courseCompletion.ts')
const { default: CertificateShare } = await vite.ssrLoadModule('/src/CertificateShare.tsx')
const { default: CourseCompletionScreen } = await vite.ssrLoadModule('/src/CourseCompletionScreen.tsx')
const { recoverCompletedCourseCertificates } = await vite.ssrLoadModule('/src/service.ts')
const { default: CertificatePostGuide } = await vite.ssrLoadModule('/src/CertificatePostGuide.tsx')
const noop = () => {}
const course = { id: 'course', name: 'Cloud Foundations', provider: 'AWS', level: 'Beginner', hours: 1, description: 'Cloud lessons', topics: [{ id: 'required', title: 'Cloud Basics', duration: '5 min' }, { id: 'optional', title: 'More Cloud', duration: '3 min', required: false }] }
const progress = { activePathId: 'another-course', topicStatus: { 'course:required': 'Mastered' }, attempts: [], savedTopics: [], activity: [] }
const certificate = { id: 'certificate', pathId: 'course', learnerName: 'Taylor', courseName: course.name, provider: course.provider, issuedAt: '2026-11-12T10:00:00Z', expiresAt: '2027-11-12T10:00:00Z', status: 'issued', validityStatus: 'valid', certificateNumber: 'CP-1234', score: 9, totalQuestions: 10, scorePercentage: 90, downloadUrl: '/api/v1/learners/me/certificates/cert/download' }

test('course completion requires all required lessons, excluding optional lessons and empty courses', () => {
  assert.equal(requiredLessonsComplete(course, progress), true)
  assert.equal(requiredLessonsComplete({ ...course, topics: [] }, progress), false)
  assert.equal(requiredLessonsComplete(course, { ...progress, topicStatus: {} }), false)
  assert.equal(earnedCertificate([], course.id), undefined)
  assert.equal(earnedCertificate([{ ...certificate, validityStatus: 'expired' }], course.id).id, certificate.id)
  assert.equal(earnedCertificate([{ ...certificate, status: 'revoked' }], course.id), undefined)
})

test('completed courses remain in the catalog with completed status and a read-again action', () => {
  const html = renderToStaticMarkup(React.createElement(Catalog, { items: [course], certificates: [certificate], providers: ['AWS'], provider: 'All providers', level: 'All levels', search: '', progress, refreshing: false, error: '', setProvider: noop, setLevel: noop, setSearch: noop, onPath: noop, onRefresh: noop }))
  assert.match(html, /Cloud Foundations/)
  assert.match(html, /Completed/)
  assert.match(html, /Review course/)
})

test('an earned certificate remains available while unearned road stops keep their quiz prerequisites', () => {
  const html = renderToStaticMarkup(React.createElement(PathView, { path: course, progress: { ...progress, topicStatus: {} }, courseComplete: false, hasCertificate: true, onFinalExam: noop, onViewCertificate: noop, onTopic: noop, onBack: noop }))
  assert.match(html, /Completed/)
  assert.match(html, /View your certificate/)
  assert.match(html, /without changing your completion/)
  assert.doesNotMatch(html, /Take final exam/)
  assert.match(html, /locked, pass earlier topic quizzes/)
})

test('all lessons mastered explains automatic topic-quiz certificate preparation', () => {
  const html = renderToStaticMarkup(React.createElement(PathView, { path: course, progress, courseComplete: true, hasCertificate: false, onFinalExam: noop, onViewCertificate: noop, onTopic: noop, onBack: noop }))
  assert.match(html, /certificate is prepared automatically/)
  assert.doesNotMatch(html, /Take final exam/)
})

test('completed course result shows the certificate and social sharing instead of next topic', () => {
  const html = renderToStaticMarkup(React.createElement(CourseCompletionScreen, { learnerId: 'learner', path: course, certificate: { ...certificate, completionSource: 'topic_quizzes', downloadUrl: null }, onIssued: noop, onView: noop, onRead: noop }))
  for (const label of ['Congratulations, course complete!', 'CP-1234', 'Taylor', 'View certificate in Profile', 'Share your certificate', 'Instagram', 'Read course again']) assert.ok(html.includes(label), label)
  assert.doesNotMatch(html, /Continue to next topic|final examination/)
})

test('profile certificate viewer offers PDF, print, and certificate-specific sharing', () => {
  const previous = globalThis.window
  globalThis.window = { location: { origin: 'https://cloudpath.example' } }
  try {
    const html = renderToStaticMarkup(React.createElement(CourseCertificateViewer, { learnerId: 'learner', certificate, onClose: noop }))
    for (const label of ['Taylor', 'Cloud Foundations', 'CP-1234', 'Print certificate', 'Download PDF', 'Share your certificate', 'Include my name']) assert.ok(html.includes(label), label)
  } finally { globalThis.window = previous }
})

test('sharing uses the selected certificate and approved fields without account or unrelated-course data', () => {
  const request = certificateShareRequest(certificate.id, false)
  assert.equal(request.certificate_id, certificate.id)
  assert.equal(request.fields.learner_display_name, false)
  assert.equal(request.fields.score, true)
  assert.equal('completed_paths' in request.fields, false)
  assert.equal('email' in request.fields, false)
  assert.equal(certificateShareUrl('https://api.example.test/card', 'https://app.example.test'), 'https://api.example.test/card')
  assert.equal(certificateShareUrl('/api/card', 'https://app.example.test'), 'https://app.example.test/api/card')
  assert.throws(() => certificateShareUrl('javascript:alert(1)', 'https://app.example.test'))
  const html = renderToStaticMarkup(React.createElement(CertificateShare, { learnerId: 'learner', certificate: { ...certificate, status: 'revoked' } }))
  assert.match(html, /cannot be shared/)
  assert.doesNotMatch(html, /Create certificate share link/)
})

test('sign-in recovers certificates for earlier completed courses and tolerates recovery failures', async () => {
  const previous = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init })
    return new Response(JSON.stringify({ id: 'recovered', path_id: course.id, certificate_number: 'CP-RECOVERED', learner_display_name: 'Taylor', course_title: course.name, provider_name: 'AWS', completion_source: 'topic_quizzes' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const recovered = await recoverCompletedCourseCertificates('learner', [course], progress, [])
    assert.equal(recovered[0].certificateNumber, 'CP-RECOVERED')
    assert.equal(recovered[0].completionSource, 'topic_quizzes')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.credentials, 'include')
    calls.length = 0
    await recoverCompletedCourseCertificates('learner', [course], progress, [certificate])
    assert.equal(calls.length, 0)
    globalThis.fetch = async () => { throw new Error('Network unavailable') }
    assert.deepEqual(await recoverCompletedCourseCertificates('learner', [course], progress, []), [])
  } finally { globalThis.fetch = previous }
})

test('social captions select the earned certificate and exclude local URLs from social posts', () => {
  assert.match(certificatePostText(certificate, 'http://localhost:8000/card'), /Cloud Foundations/)
  assert.match(certificatePostText(certificate), /CP-1234/)
  assert.doesNotMatch(certificatePostText(certificate, 'http://localhost:8000/card'), /localhost/)
  assert.equal(isPublicCertificateLink('https://certs.cloudpath.dev/card'), true)
  for (const url of ['http://localhost:8000/card', 'https://localhost/card', 'https://127.0.0.1/card', 'https://192.168.1.3/card', 'https://172.16.2.1/card', 'https://[::1]/card', 'https://service.local/card']) assert.equal(isPublicCertificateLink(url), false, url)
})

test('certificate PNG and PDF requests use authenticated binary endpoints for the selected certificate', async () => {
  const { certificateImage, certificateAssetPath } = await vite.ssrLoadModule('/src/certificateImage.ts')
  const previous = globalThis.fetch
  const calls = []
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); return new Response(new Uint8Array([137,80,78,71]), { headers: { 'Content-Type': 'image/png' } }) }
  try {
    const file = await certificateImage({ ...certificate, learnerId: 'owner' }, false)
    assert.equal(file.name, 'CP-1234.png')
    assert.equal(file.type, 'image/png')
    assert.match(calls[0].url, /learners\/owner\/certificates\/certificate\/image\.png\?include_name=false/)
    assert.equal(calls[0].init.credentials, 'include')
    assert.equal(calls[0].init.cache, 'no-store')
    assert.match(certificateAssetPath({ ...certificate, learnerId: 'owner' }, false), /\/download$/)
  } finally { globalThis.fetch = previous }
})

test('LinkedIn manual posting shows the exact certificate and upload steps before leaving Cloudpath', () => {
  const file = new File(['certificate'], 'CP-1234.png', { type: 'image/png' })
  const html = renderToStaticMarkup(React.createElement(CertificatePostGuide, { platform: 'LinkedIn', courseName: course.name, file, onDownload: noop, onCopyImage: noop, onCopyCaption: noop, onClose: noop }))
  for (const label of ['Post your certificate on LinkedIn', 'Cloud Foundations', 'CP-1234.png', 'does not attach the certificate automatically', 'Download image for LinkedIn', 'Copy certificate image', 'Copy post caption', 'Start a post', 'Photo', 'Upload from computer', 'Open LinkedIn']) assert.ok(html.includes(label), label)
  assert.match(html, /href="https:\/\/www.linkedin.com\/feed\/" target="_blank" rel="noopener noreferrer"/)
  assert.doesNotMatch(html, /oauth|api.linkedin|Post successfully|Certificate posted/)
})

test('other platform guides also require manual image attachment and do not claim automatic posting', () => {
  const file = new File(['certificate'], 'CP-1234.png', { type: 'image/png' })
  for (const platform of ['Facebook', 'Instagram', 'SoloLearn']) {
    const html = renderToStaticMarkup(React.createElement(CertificatePostGuide, { platform, courseName: course.name, file, onDownload: noop, onCopyImage: noop, onCopyCaption: noop, onClose: noop }))
    assert.ok(html.includes(`Open ${platform}`))
    assert.ok(html.includes('CP-1234.png'))
    assert.ok(html.includes('does not attach the certificate automatically'))
  }
})

test('copying a certificate image uses PNG bytes and gives a download fallback when blocked', async () => {
  const { copyCertificateImage } = await vite.ssrLoadModule('/src/certificateImage.ts')
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const itemDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'ClipboardItem')
  const copied = []
  Object.defineProperty(globalThis, 'ClipboardItem', { configurable: true, value: class { constructor(data) { this.data = data } } })
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { write: async items => copied.push(items) } } })
  try {
    const file = new File(['selected certificate PNG'], 'CP-1234.png', { type: 'image/png' })
    await copyCertificateImage(file)
    assert.equal(copied[0][0].data['image/png'], file)
    globalThis.navigator.clipboard.write = async () => { throw new Error('Permission denied') }
    await assert.rejects(copyCertificateImage(file), /Download the image and attach the PNG instead/)
    delete globalThis.ClipboardItem
    await assert.rejects(copyCertificateImage(file), /Image copying is unavailable/)
  } finally {
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor); else delete globalThis.navigator
    if (itemDescriptor) Object.defineProperty(globalThis, 'ClipboardItem', itemDescriptor); else delete globalThis.ClipboardItem
  }
})
