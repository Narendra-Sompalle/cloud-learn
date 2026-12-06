import { useState } from 'react'
import { profileAvatarUrl } from './api'
import './learner-avatar.css'

export default function LearnerAvatar({
  name,
  imageUrl,
  className = '',
}: {
  name: string
  imageUrl?: string | null
  className?: string
}) {
  const source = profileAvatarUrl(imageUrl)
  const [failed, setFailed] = useState<string>()
  const initials =
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?'
  return (
    <span className={`learner-avatar ${className}`} aria-hidden="true">
      {source && source !== failed ? (
        <img
          src={source}
          alt=""
          loading="lazy"
          decoding="async"
          crossOrigin="use-credentials"
          onError={() => setFailed(source)}
        />
      ) : (
        initials
      )}
    </span>
  )
}
