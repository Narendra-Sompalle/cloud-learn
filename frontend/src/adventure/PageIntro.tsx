import type { ReactNode } from 'react'
import { Cloud, type LucideIcon } from 'lucide-react'

export default function PageIntro({
  eyebrow,
  title,
  description,
  icon: Icon = Cloud,
  children,
  className = '',
  compact = false,
}: {
  eyebrow: string
  title: string
  description: ReactNode
  icon?: LucideIcon
  children?: ReactNode
  className?: string
  compact?: boolean
}) {
  if (compact)
    return (
      <header className={`adv-page-intro is-compact ${className}`}>
        <div className="adv-intro-copy">
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {children && <div className="adv-intro-actions">{children}</div>}
      </header>
    )
  return (
    <header className={`adv-page-intro ${className}`}>
      <div className="adv-intro-copy">
        <span className="adv-kicker">
          <Icon size={12} />
          {eyebrow}
        </span>
        <h1>{title}</h1>
        <p>{description}</p>
        {children && <div className="adv-intro-actions">{children}</div>}
      </div>
    </header>
  )
}
