import { ArrowRight, Award, Sparkles } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import type { Certification, CourseCertificate, LearnerProgress } from '../types'
import type { AdventureScreen } from './types'
import HomeCourses from './HomeCourses'
import type { CertificationRecommendation } from '../api'

export default function AdventureDashboard({ path, catalog, onPath, progress, certificates, error, onNavigate, recommendations }: {
  path: Certification
  catalog: Certification[]
  onPath: (id: string) => void
  progress: LearnerProgress
  certificates?: CourseCertificate[]
  error: string
  onNavigate: (screen: AdventureScreen) => void
  recommendations: CertificationRecommendation[]
}) {
  const reduced = useReducedMotion()
  return (
    <div className="adv-dashboard cp-sololearn-dashboard">
      {error && <p className="adv-inline-error" role="status">Your study stats could not refresh. Your learning paths are still available.</p>}

      <motion.div initial={reduced ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <HomeCourses
          catalog={catalog}
          progress={progress}
          activePathId={path.id}
          certificates={certificates}
          onPath={onPath}
        />
      </motion.div>

      {recommendations.length > 0 && <section className="cp-recommendations" aria-labelledby="cp-recommendations-heading">
        <div className="cp-discovery-heading">
          <div><span className="adv-kicker"><Sparkles size={13}/> PICK UP A NEW SKILL</span><h2 id="cp-recommendations-heading">Recommended for you</h2></div>
          <button type="button" onClick={() => onNavigate('certification-paths')}>See all <ArrowRight size={16}/></button>
        </div>
        <div className="cp-recommendation-list">
          {recommendations.slice(0, 4).map(item => (
            <button type="button" className="cp-recommendation-card" key={`${item.exam_code}-${item.credential_name}`} onClick={() => onNavigate('certification-paths')}>
              <span className="cp-recommendation-icon"><Award size={25}/></span>
              <span className="cp-recommendation-copy"><small>{item.provider} · {item.exam_code}</small><b>{item.credential_name}</b><span>{item.rationale || item.summary}</span></span>
              <ArrowRight className="cp-recommendation-arrow" size={18}/>
            </button>
          ))}
        </div>
      </section>}

    </div>
  )
}
