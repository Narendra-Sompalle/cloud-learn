import type { ChallengeCourse } from './challengeApi'

export default function ChallengeCourseSelector({ courses, value, disabled, onChange, allowAll = false }: { courses: ChallengeCourse[]; value: string; disabled: boolean; onChange: (id: string) => void; allowAll?: boolean }) {
  return <label className="challenge-course-select challenge-form-label">{allowAll ? 'Filter by course' : 'Select your course'}<select value={value} disabled={disabled} onChange={event => onChange(event.target.value)}><option value="">{allowAll ? 'All your courses' : 'Select a course'}</option>{courses.map(item => <option key={item.id} value={item.id}>{item.name}{item.status === 'completed' ? ' (Completed)' : ''}</option>)}</select></label>
}
