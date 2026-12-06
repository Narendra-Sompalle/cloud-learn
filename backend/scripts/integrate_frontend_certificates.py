"""Apply the prepared backend certificate API integration to the sibling UI."""

from pathlib import Path

ROOT = Path("/home/naren/certification")


def replace(path, old, new):
    file = ROOT / path
    text = file.read_text()
    if old not in text:
        raise SystemExit(f"Expected source block not found in {path}; no changes applied there")
    file.write_text(text.replace(old, new, 1))


replace("src/types.ts",
"export type PracticeTestResult = { attempt_id: string; mode: 'learning' | 'exam'; status: string; score: number; total_questions: number; completed_at: string; answers: PracticeAnswerResult[] }\nexport type CourseCertificate = { id: string; certificateNumber: string; learnerId: string; learnerName: string; pathId: string; courseName: string; provider: Provider; score: number; totalQuestions: number; issuedAt: string }",
"export type CertificateApi = { id: string; path_id: string; certificate_number: string; course_title: string; learner_display_name: string; score: number; total_questions: number; score_percentage: number; issued_at: string; download_url: string; provider_name?: string }\nexport type PracticeTestResult = { attempt_id: string; mode: 'learning' | 'exam'; status: string; score: number; total_questions: number; completed_at: string; answers: PracticeAnswerResult[]; passed?: boolean; pass_threshold?: number; certificate?: CertificateApi | null }\nexport type CourseCertificate = { id: string; certificateNumber: string; learnerId: string; learnerName: string; pathId: string; courseName: string; provider: Provider; score: number; totalQuestions: number; issuedAt: string; scorePercentage?: number; downloadUrl?: string }")

replace("src/service.ts",
"const CERTIFICATES_KEY = 'cloudpath-course-certificates-v1'\n\nexport const getCourseCertificates = (): CourseCertificate[] => {\n  try { const value: unknown = JSON.parse(localStorage.getItem(CERTIFICATES_KEY) ?? '[]'); return Array.isArray(value) ? value as CourseCertificate[] : [] }\n  catch { return [] }\n}\nexport const saveCourseCertificate = (certificate: CourseCertificate): CourseCertificate[] => {\n  const current = getCourseCertificates()\n  const next = [certificate, ...current.filter(item => item.pathId !== certificate.pathId)]\n  try { localStorage.setItem(CERTIFICATES_KEY, JSON.stringify(next)) } catch { /* The current visit can still display the issued certificate. */ }\n  return next\n}\n",
"type CertificateApi = { id: string; certificate_number: string; course_title: string; learner_display_name: string; score: number; total_questions: number; score_percentage: number; issued_at: string; download_url: string; provider_name?: string }\nconst mapCertificate = (item: CertificateApi, learnerId: string): CourseCertificate => ({ id: item.id, certificateNumber: item.certificate_number, learnerId, learnerName: item.learner_display_name, pathId: '', courseName: item.course_title, provider: item.provider_name?.toLowerCase().includes('azure') ? 'Microsoft Azure' : item.provider_name?.toLowerCase().includes('google') ? 'Google Cloud' : 'AWS', score: item.score, totalQuestions: item.total_questions, issuedAt: item.issued_at, scorePercentage: item.score_percentage, downloadUrl: item.download_url })\nexport const getCourseCertificates = async (learnerId: string) => (await apiRequest<CertificateApi[]>(`/api/v1/learners/${encodeURIComponent(learnerId)}/certificates`)).map(item => mapCertificate(item, learnerId))\nexport const certificateFromFinalExam = (item: CertificateApi, learnerId: string) => mapCertificate(item, learnerId)\nexport const certificateDownloadUrl = (path: string) => `${API_BASE_URL}${path}`\n")

replace("src/service.ts", "type CertificateApi = { id: string; certificate_number:", "type CertificateApi = { id: string; path_id: string; certificate_number:")
replace("src/service.ts", "pathId: '', courseName: item.course_title", "pathId: item.path_id, courseName: item.course_title")

replace("src/service.ts",
"export const submitPracticeAttempt = (attemptId: string, answers: PracticeAnswer[]) => apiRequest<PracticeTestResult>(`/api/v1/practice-tests/${encodeURIComponent(attemptId)}/submit`, { method: 'POST', body: JSON.stringify({ answers }) })",
"export const submitPracticeAttempt = (attemptId: string, answers: PracticeAnswer[]) => apiRequest<PracticeTestResult>(`/api/v1/practice-tests/${encodeURIComponent(attemptId)}/submit`, { method: 'POST', body: JSON.stringify({ answers }) })\n\ntype FinalExamStarted = { attempt_id: string; path_id: string; status: string; total_questions: number; questions: PracticeAttempt['questions'] }\nexport const startFinalExam = async (learnerId: string, pathId: string, questionCount: number): Promise<PracticeAttempt> => {\n  const value = await apiRequest<FinalExamStarted>(`/api/v1/learners/${encodeURIComponent(learnerId)}/paths/${encodeURIComponent(pathId)}/final-exam`, { method: 'POST', body: JSON.stringify({ question_count: questionCount }) })\n  return { id: value.attempt_id, mode: 'learning', status: value.status, question_set_id: null, total_questions: value.total_questions, questions: value.questions }\n}\nexport const submitFinalExamAttempt = (attemptId: string, answers: PracticeAnswer[]) => apiRequest<PracticeTestResult>(`/api/v1/final-exams/${encodeURIComponent(attemptId)}/submit`, { method: 'POST', body: JSON.stringify({ answers }) })")

replace("src/App.tsx",
"import { getCatalog, getCourseCertificates, getLearnerProgress, getOrCreateLearnerId, resetDemoProgress, saveCourseCertificate, saveQuizAttempt, setActivePath, setTopicStatus, toggleSavedTopic, topicStatus } from './service'",
"import { getCatalog, getCourseCertificates, getLearnerProgress, getOrCreateLearnerId, resetDemoProgress, saveQuizAttempt, setActivePath, setTopicStatus, toggleSavedTopic, topicStatus } from './service'")
replace("src/App.tsx", "useState<CourseCertificate[]>(getCourseCertificates)", "useState<CourseCertificate[]>([])")
replace("src/App.tsx",
"const issueCertificate = (certificate: CourseCertificate) => { const saved = saveCourseCertificate(certificate); setCourseCertificates(saved); setNotice('Certificate earned and saved to your profile') }",
"const issueCertificate = (certificate: CourseCertificate) => { setCourseCertificates(current => [certificate, ...current.filter(item => item.id !== certificate.id && item.pathId !== certificate.pathId)]); setNotice('Certificate issued and saved to your profile') }")
replace("src/App.tsx",
"const id = await getOrCreateLearnerId(displayName); setLearnerId(id); await loadDashboard(id)",
"const id = await getOrCreateLearnerId(displayName); setLearnerId(id); const savedCertificates = await getCourseCertificates(id); setCourseCertificates(savedCertificates); await loadDashboard(id)")

replace("src/PracticeTest.tsx",
"import { getOrCreatePracticeLearner, getPracticeExams, startPracticeAttempt, submitPracticeAttempt } from './service'",
"import { certificateFromFinalExam, getOrCreatePracticeLearner, getPracticeExams, startFinalExam, startPracticeAttempt, submitFinalExamAttempt, submitPracticeAttempt } from './service'")
replace("src/PracticeTest.tsx", "const finalExamPassed = !!result && result.total_questions > 0 && result.score / result.total_questions * 100 >= 70", "const finalExamPassed = !!result && (result.passed ?? (result.total_questions > 0 && result.score / result.total_questions * 100 >= 70))")
replace("src/PracticeTest.tsx",
"setFinalExamActive(!!finalExamPath && mode === 'learning' && (selection as { path: Certification }).path.id === finalExamPath.id)\n      setIssuedCertificate(null)\n      const request = mode === 'learning'\n        ? { mode, learning_path_id: (selection as { path: Certification }).path.id, question_count: 10 } as const\n        : { mode, exam_id: (selection as { exam: PracticeExam }).exam.id, question_count: 10 } as const\n      let nextAttempt: PracticeAttempt\n      try { nextAttempt = await startPracticeAttempt(learnerId, request) }\n      catch (reason) {\n        const available = mode === 'exam' && reason instanceof Error ? Number(reason.message.match(/Only (\\d+) eligible questions are available/i)?.[1] ?? 0) : 0\n        if (!available || available >= request.question_count) throw reason\n        nextAttempt = await startPracticeAttempt(learnerId, { ...request, question_count: available })\n      }",
"const isFinalExam = !!finalExamPath && mode === 'learning' && (selection as { path: Certification }).path.id === finalExamPath.id\n      setFinalExamActive(isFinalExam)\n      setIssuedCertificate(null)\n      const request = mode === 'learning'\n        ? { mode, learning_path_id: (selection as { path: Certification }).path.id, question_count: 10 } as const\n        : { mode, exam_id: (selection as { exam: PracticeExam }).exam.id, question_count: 10 } as const\n      let nextAttempt: PracticeAttempt\n      if (isFinalExam) {\n        nextAttempt = await startFinalExam(learnerId, (selection as { path: Certification }).path.id, request.question_count)\n      } else {\n        try { nextAttempt = await startPracticeAttempt(learnerId, request) }\n        catch (reason) {\n          const available = mode === 'exam' && reason instanceof Error ? Number(reason.message.match(/Only (\\d+) eligible questions are available/i)?.[1] ?? 0) : 0\n          if (!available || available >= request.question_count) throw reason\n          nextAttempt = await startPracticeAttempt(learnerId, { ...request, question_count: available })\n        }\n      }")
replace("src/PracticeTest.tsx",
"const submitted = await submitPracticeAttempt(attempt.id, completeAnswers)\n      setResult(submitted)\n      if (finalExamActive && finalExamPath && submitted.total_questions > 0 && submitted.score / submitted.total_questions * 100 >= 70) {\n        const issuedAt = submitted.completed_at\n        const certificate: CourseCertificate = { id: crypto.randomUUID(), certificateNumber: `CP-${new Date(issuedAt).getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, learnerId, learnerName: displayName, pathId: finalExamPath.id, courseName: finalExamPath.name, provider: finalExamPath.provider, score: submitted.score, totalQuestions: submitted.total_questions, issuedAt }\n        setIssuedCertificate(certificate)\n        onCertificateIssued(certificate)\n      }",
"const submitted = finalExamActive ? await submitFinalExamAttempt(attempt.id, completeAnswers) : await submitPracticeAttempt(attempt.id, completeAnswers)\n      setResult(submitted)\n      if (finalExamActive && submitted.passed && submitted.certificate) {\n        const certificate = certificateFromFinalExam(submitted.certificate, learnerId)\n        setIssuedCertificate(certificate)\n        onCertificateIssued(certificate)\n      }")
replace("src/PracticeTest.tsx", "— 70% required to pass", "— {result.pass_threshold ?? 70}% required to pass")
replace("src/PracticeTest.tsx", "Score at least 70% to earn a certificate.", "Pass mark: the threshold returned by the final-exam API.")
replace("src/PracticeTest.tsx", "has been saved to your profile.", "has been issued to your profile.")

replace("src/App.tsx",
"import { getCatalog, getCourseCertificates, getLearnerProgress, getOrCreateLearnerId, resetDemoProgress, saveQuizAttempt, setActivePath, setTopicStatus, toggleSavedTopic, topicStatus } from './service'",
"import { certificateDownloadUrl, getCatalog, getCourseCertificates, getLearnerProgress, getOrCreateLearnerId, resetDemoProgress, saveQuizAttempt, setActivePath, setTopicStatus, toggleSavedTopic, topicStatus } from './service'")
replace("src/App.tsx",
"<button className=\"button subtle-button\" onClick={printCertificate}><Award size={15}/>Print certificate</button>",
"<button className=\"button subtle-button\" onClick={printCertificate}><Award size={15}/>Print certificate</button>{certificate.downloadUrl && <a className=\"button subtle-button\" href={certificateDownloadUrl(certificate.downloadUrl)} target=\"_blank\" rel=\"noreferrer\" download><Award size={15}/>Download PDF</a>}")

print("Frontend final-exam and certificate API integration applied.")
