// Presentation contracts mirrored from the existing web assessment renderer.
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

export type QuestionResponse = string | string[] | Record<string, string | string[]>
