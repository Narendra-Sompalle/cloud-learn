export type Provider = string
export type TopicStatus = 'Not started' | 'Learning' | 'Needs review' | 'Mastered'
export type DocumentationSource = { title: string; provider: Provider; topic: string; url: string; sample: boolean }
export type Question = { id: string; kind: 'Multiple choice' | 'Scenario'; prompt: string; options: string[]; answer: number; explanation: string; concept: string; optionIds?: string[] }
export type Topic = { id: string; title: string; duration: string; summary: string; keyTerms: string[]; example: string; simple: string; simpleExample: string; contentHtml?: string; docs: DocumentationSource[]; questions: Question[]; required?: boolean }
export type Certification = { id: string; provider: Provider; name: string; level: string; hours: number; description: string; topics: Topic[]; imageUrl?: string; imageAlt?: string; credentials?: { id?: string; name: string; code?: string; status?: string }[] }
export type QuizAttempt = { id: string; pathId: string; topicId: string; score: number; total: number; passed: boolean; date: string; concepts: string[] }
export type LearnerProgress = { activePathId: string; topicStatus: Record<string, TopicStatus>; savedTopics: string[]; attempts: QuizAttempt[]; activity: { label: string; date: string }[] }
export type CertificationStep = { id?: string; credential_id?: string | null; name: string; exam: string; note: string; url: string; optional?: boolean; required?: boolean }
export type CertificationJourney = { id: string; provider: Provider; area?: string; role: string; title: string; summary: string; steps: CertificationStep[] }
export type PracticeExam = { id: string; provider_id: string; provider_name?: string; exam_code: string; name: string; level: string; availability: string; status?: string; question_bank_available?: boolean; question_count?: number; question_bank_source?: string | null }
export type ExamQuestionBankOption = { id: string; label: string; choice_label: string; position: number }
export type ExamQuestionBankItem = {
  id: string
  position: number
  question_type: PracticeQuestionType
  prompt: string
  instructions?: string | null
  note?: string | null
  concept: string
  difficulty: string | null
  content: Record<string, unknown>
  options: ExamQuestionBankOption[]
  source: string | Record<string, unknown>
}
export type ExamQuestionBankPage = { items: ExamQuestionBankItem[]; pagination: { total: number; limit: number; offset: number } }
export type PracticeOption = { id: string; text: string; label?: string; choice_label?: string; position?: number }
export type PracticeQuestionType = 'single_choice' | 'multiple_select' | 'yes_no_statements' | 'drag_drop_match' | 'drag_drop_workflow' | 'image_choice' | 'hotspot' | string
export type PracticeQuestionContent = {
  required_selections?: number
  statements?: { id: string; text: string; options?: PracticeOption[] }[]
  items?: PracticeOption[]
  modules?: PracticeOption[]
  answer_areas?: (PracticeOption & { x?: number; y?: number; width?: number; height?: number })[]
  workflow_nodes?: { id: string; kind?: string; label?: string; text?: string; position?: number | { x: number; y: number }; x?: number; y?: number; width?: number; height?: number }[]
  connections?: { from: string; to: string }[]
  workflow_width?: number
  workflow_height?: number
  reuse_rule?: string
  reuse_items?: boolean
  item_bank_label?: string
  answer_area_label?: string
  answer_mode?: 'dropdown' | 'drag_drop' | string
  text_before?: string
  dropdown_responses?: { id: string; text_before?: string; text_after?: string; options: PracticeOption[] }[]
  inline_prompt?: boolean
  image?: string | { url?: string; alt?: string }
  media?: { url?: string; type?: string; alt?: string }[]
  hotspots?: { id: string; label: string; x: number; y: number; width?: number; height?: number }[]
}
export type PracticeQuestion = {
  id: string
  position?: number
  source_question_number?: number | null
  source_page?: number | null
  prompt: string
  question_html?: string
  concept?: string
  difficulty?: string | null
  source?: string | Record<string, unknown>
  options: PracticeOption[]
  question_type?: PracticeQuestionType
  interaction_type?: string
  type?: string
  select_count?: number
  content?: PracticeQuestionContent
  case_study?: string | { title?: string; content?: string; body?: string }
  prompt_bullets?: string[]
  exam_instruction?: string
  exam_note?: string
  sentence_completion?: string
  statements?: { id: string; text: string; options?: PracticeOption[] }[]
  matching_items?: PracticeOption[]
  match_targets?: (PracticeOption & { x?: number; y?: number; width?: number; height?: number })[]
  image_url?: string
  diagram_url?: string
  hotspots?: { id: string; label: string; x: number; y: number; width?: number; height?: number }[]
  unavailable_reason?: string
}
export type PracticeAttempt = { id: string; mode: 'learning' | 'exam'; status: string; question_set_id: string | null; total_questions: number; questions: PracticeQuestion[]; supervised?: boolean }
export type PracticeAnswer = { question_id: string; selected_option_id?: string; selected_option_ids?: string[]; response?: unknown }
export type PracticeAnswerResult = Pick<PracticeAnswer, 'question_id'> & { is_correct: boolean; selected_option_id?: string | null; selected_option_ids?: string[]; correct_option_id?: string; correct_option_ids?: string[]; response?: unknown; correct_response?: unknown; explanation?: string }
export type CertificateApi = { completion_source?: 'final_exam' | 'topic_quizzes'; id: string; path_id: string; certificate_number: string; course_title: string; learner_display_name: string; score: number; total_questions: number; score_percentage: number; issued_at: string; expires_at: string; download_url?: string | null; provider_name: string; status: string; validity_status: string }
export type PracticeTestResult = { attempt_id: string; mode: 'learning' | 'exam'; status: string; score: number | null; total_questions: number; completed_at: string; answers: PracticeAnswerResult[]; passed?: boolean | null; pass_threshold?: number; certificate?: CertificateApi | null; review_available?: boolean; summary_available?: boolean }
export type PracticeTestHistoryItem = { id: string; exam_id: string | null; mode: 'learning' | 'exam'; question_set_id: string; question_offset: number; score: number; total_questions: number; score_percentage: number; passed: boolean; pass_threshold: number; completed_at: string }
export type PracticeTestReview = PracticeAttempt & { result: PracticeTestResult }
export type CourseCertificate = { completionSource?: 'final_exam' | 'topic_quizzes'; id: string; certificateNumber: string; learnerId: string; learnerName: string; pathId: string; courseName: string; provider: Provider; score: number; totalQuestions: number; issuedAt: string; expiresAt: string; scorePercentage: number; downloadUrl?: string | null; status: string; validityStatus: string }
