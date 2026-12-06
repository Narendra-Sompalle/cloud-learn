import { ArrowRight, CheckCircle2, Cloud } from 'lucide-react'
import { useMemo, useState } from 'react'
import type { Certification, CourseCertificate, LearnerProgress } from '../types'
import { earnedCertificate, hasCourseProgress } from '../courseCompletion'
import { topicStatus } from '../service'
import { Progress, SpringButton } from './ui'

export default function HomeCourses({
  catalog,
  progress,
  activePathId,
  certificates = [],
  onPath,
}: {
  catalog: Certification[]
  progress: LearnerProgress
  activePathId: string
  certificates?: CourseCertificate[]
  onPath: (id: string) => void
}) {
  const [tab, setTab] = useState<'progress' | 'complete' | null>(null)
  const stats = useMemo(() => catalog.map(course => {
    const hasCertificate = Boolean(earnedCertificate(certificates, course.id))
    const mastered = hasCertificate ? course.topics.length
      : course.topics.filter(topic => topicStatus(progress, course.id, topic.id) === 'Mastered').length
    const pct = hasCertificate ? 100 : Math.round(mastered / Math.max(1, course.topics.length) * 100)
    const started = hasCourseProgress(course, progress)
    return { course, mastered, pct, started, complete: hasCertificate || (course.topics.length > 0 && mastered === course.topics.length) }
  }), [catalog, progress, certificates])
  const inProgress = stats.filter(item => item.started && !item.complete)
  const featured = inProgress.find(item => item.course.id === activePathId) ?? inProgress[0]
  const completed = stats.filter(item => item.complete)
  const selectedTab = tab ?? (inProgress.length ? 'progress' : 'complete')
  const rows = selectedTab === 'complete' ? completed : inProgress.filter(item => item.course.id !== featured?.course.id)
  const nextLesson = featured?.course.topics.find(topic => topicStatus(progress, featured.course.id, topic.id) !== 'Mastered')?.title

  if (!inProgress.length && !completed.length) return null

  const CourseIcon = ({ course }: { course: Certification }) => course.imageUrl
    ? <img src={course.imageUrl} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true }}/>
    : <span className="cp-course-monogram" aria-hidden="true">{course.provider.slice(0, 1).toUpperCase()}</span>

  return (
    <section className="cp-home-courses" aria-label="My courses">
      <div className="cp-my-courses-heading">
        <h2>My Courses</h2>
        <div className="cp-course-tabs" role="group" aria-label="Filter courses">
          <button type="button" aria-pressed={selectedTab === 'progress'} className={selectedTab === 'progress' ? 'is-active' : ''} onClick={() => setTab('progress')}>
            In Progress <span>{inProgress.length}</span>
          </button>
          <button type="button" aria-pressed={selectedTab === 'complete'} className={selectedTab === 'complete' ? 'is-active' : ''} onClick={() => setTab('complete')}>
            Complete <span>{completed.length}</span>
          </button>
        </div>
      </div>

      {selectedTab === 'progress' && featured && (
        <article className="cp-featured-course">
          <div className="cp-featured-course-top">
            <div className="cp-course-icon"><CourseIcon course={featured.course}/></div>
            <div className="cp-featured-copy">
              <span>CONTINUE</span>
              <h3>{featured.course.name}</h3>
              <small>{featured.course.provider} · {featured.course.level}</small>
            </div>
            <SpringButton className="cp-resume-course" onClick={() => onPath(featured.course.id)}>
              Resume <ArrowRight size={17}/>
            </SpringButton>
          </div>
          <div className="cp-featured-progress-copy">
            <strong>{featured.pct}%</strong>
            <span>{featured.mastered} of {featured.course.topics.length} lessons</span>
            {nextLesson && <small>Next: {nextLesson}</small>}
          </div>
          <Progress value={featured.pct} label={`${featured.course.name} progress`} className="course-progress-walk" walker/>
        </article>
      )}

      {rows.length > 0 ? (
        <div className="cp-course-list" aria-label={selectedTab === 'complete' ? 'Completed courses' : 'Other courses in progress'}>
          {rows.map(({ course, mastered, pct, complete: isComplete }) => (
            <SpringButton key={course.id} className="cp-course-row" onClick={() => onPath(course.id)} aria-label={`${isComplete ? 'Review' : 'Continue'} ${course.name}`}>
              <span className="cp-course-icon"><CourseIcon course={course}/></span>
              <span className="cp-course-row-copy"><b>{course.name}</b><small>{mastered} of {course.topics.length} lessons</small></span>
              {isComplete
                ? <span className="cp-complete-mark"><CheckCircle2 size={19}/> Complete</span>
                : <><span className="cp-course-row-progress"><Progress value={pct} label={`${course.name} progress`}/></span><b className="cp-course-row-pct">{pct}%</b></>}
              <ArrowRight className="cp-course-row-arrow" size={17}/>
            </SpringButton>
          ))}
        </div>
      ) : selectedTab === 'complete' ? (
        <div className="cp-course-empty"><CheckCircle2 size={22}/><b>No completed courses yet</b><span>Finish a learning path and it will appear here.</span></div>
      ) : !featured ? (
        <div className="cp-course-empty"><Cloud size={22}/><b>Your course list is empty</b><span>Explore tracks to find your next learning path.</span></div>
      ) : null}
    </section>
  )
}
