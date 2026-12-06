import { forwardRef, useEffect, useRef, type ReactNode } from 'react'
import { motion, useReducedMotion, type HTMLMotionProps } from 'framer-motion'
import { X } from 'lucide-react'
import { drawStudentRunner25D } from './cartoonEngine'
import { useCartoon } from './CartoonState'

function CourseWalker({ reduced }: { reduced: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { traits, portrait, aiSprite, useAi } = useCartoon()

  useEffect(() => {
    const surface = canvas.current
    const ctx = surface?.getContext('2d')
    if (!surface || !ctx) return
    const width = 52
    const height = 88
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    surface.width = Math.round(width * dpr)
    surface.height = Math.round(height * dpr)
    let frame = 0
    const draw = (now: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)
      ctx.save()
      ctx.translate(width / 2, height - 2)
      ctx.scale(0.72, 0.72)
      drawStudentRunner25D(ctx, {
        time: reduced ? 0 : now / 1000,
        isMoving: !reduced,
        celebrateProgress: 0,
        traits,
        nonAiPortraitCanvas: portrait,
        aiImage: aiSprite,
        useAiHead: useAi,
      })
      ctx.restore()
      if (!reduced) frame = requestAnimationFrame(draw)
    }
    if (reduced) draw(0)
    else frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [traits, portrait, aiSprite, useAi, reduced])

  return <canvas ref={canvas} className="course-progress-walker" aria-hidden="true" />
}

export const SpringButton = forwardRef<
  HTMLButtonElement,
  HTMLMotionProps<'button'>
>(function SpringButton({ children, className = '', ...props }, ref) {
  const reduced = useReducedMotion()
  return (
    <motion.button
      ref={ref}
      type="button"
      whileHover={reduced ? undefined : { scale: 1.03, y: -2 }}
      whileTap={reduced ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 400, damping: 24 }}
      className={`adv-button ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  )
})

export function Panel({
  children,
  className = '',
  delay = 0,
}: {
  children: ReactNode
  className?: string
  delay?: number
}) {
  const reduced = useReducedMotion()
  return (
    <motion.section
      initial={reduced ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={reduced ? undefined : { y: -2 }}
      transition={{
        type: 'spring',
        stiffness: 180,
        damping: 25,
        delay: reduced ? 0 : delay,
      }}
      className={`adv-panel rounded-3xl border border-slate-200/80 bg-white/80 p-6 shadow-cloud backdrop-blur-xl ${className}`}
    >
      {children}
    </motion.section>
  )
}

export function Progress({
  value,
  label,
  className = '',
  walker = false,
}: {
  value: number
  label: string
  className?: string
  walker?: boolean
}) {
  const reduced = useReducedMotion()
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
  return (
    <div
      className={`adv-progress ${className}`}
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <motion.span
        initial={false}
        animate={{ width: `${pct}%` }}
        transition={{ duration: reduced ? 0 : 0.65, ease: 'easeOut' }}
      />
      {walker && <CourseWalker reduced={Boolean(reduced)}/>}
    </div>
  )
}

export function Nimbus({
  size = 100,
  happy = false,
}: {
  size?: number
  happy?: boolean
}) {
  const reduced = useReducedMotion()
  return (
    <motion.svg
      width={size}
      height={size * 0.85}
      viewBox="0 0 140 120"
      fill="none"
      role="img"
      aria-label="Nimbus, your cloud learning companion"
      animate={reduced ? undefined : { y: [0, -7, 0], rotate: [-3, 2, -3] }}
      transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
    >
      <ellipse cx="70" cy="109" rx="41" ry="5" fill="var(--color-accent)" opacity=".1" />
      <path
        d="M30 86C8 86 7 52 29 47C25 17 62 7 80 28C102 13 126 33 120 55C143 66 130 94 109 94H39C35 94 32 91 30 86Z"
        fill="var(--color-accent-soft)"
      />
      <path
        d="M28 79C9 79 10 48 31 44C29 17 61 12 77 31C97 16 119 34 114 54C135 61 124 86 105 86H38C34 86 31 84 28 79Z"
        fill="white"
      />
      <path
        d="M43 51L48 48M87 48L92 51"
        stroke="var(--color-accent)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {happy ? (
        <>
          <path
            d="M45 59Q50 51 55 59M81 59Q86 51 91 59"
            stroke="var(--color-text)"
            strokeWidth="4"
            strokeLinecap="round"
          />
        </>
      ) : (
        <>
          <ellipse cx="51" cy="58" rx="4" ry="6" fill="var(--color-text)" />
          <ellipse cx="87" cy="58" rx="4" ry="6" fill="var(--color-text)" />
          <circle cx="52" cy="56" r="1.3" fill="white" />
          <circle cx="88" cy="56" r="1.3" fill="white" />
        </>
      )}
      <ellipse cx="40" cy="68" rx="7" ry="4" fill="#fda4af" opacity=".65" />
      <ellipse cx="98" cy="68" rx="7" ry="4" fill="#fda4af" opacity=".65" />
      <path
        d="M62 69Q69 77 76 69"
        stroke="var(--color-text)"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M105 22L108 13L111 22L120 25L111 28L108 37L105 28L96 25Z"
        fill="#fbbf24"
      />
    </motion.svg>
  )
}

export function Confetti({ show }: { show: boolean }) {
  const reduced = useReducedMotion()
  if (!show || reduced) return null
  return (
    <div className="adv-confetti" aria-hidden="true">
      {Array.from({ length: 34 }, (_, i) => (
        <motion.i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: ['var(--color-accent)', 'var(--color-success)', '#fbbf24', '#38bdf8', '#f472b6'][
              i % 5
            ],
          }}
          initial={{ y: -20, opacity: 1, rotate: i * 22 }}
          animate={{ y: '100vh', opacity: 0, rotate: i * 61 }}
          transition={{
            duration: 1.7 + (i % 4) * 0.3,
            delay: (i % 8) * 0.05,
            ease: 'easeOut',
          }}
        />
      ))}
    </div>
  )
}

export function AdventureDialog({
  title,
  children,
  onClose,
  className = '',
}: {
  title: string
  children: ReactNode
  onClose: () => void
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    const dialog = ref.current
    dialog?.showModal()
    return () => {
      dialog?.close()
      previous?.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={`adv-dialog ${className}`}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          const rect = event.currentTarget.getBoundingClientRect()
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            onClose()
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        className="adv-dialog-content"
      >
        <SpringButton
          className="adv-dialog-close"
          aria-label={`Close ${title}`}
          onClick={onClose}
        >
          <X size={20} />
        </SpringButton>
        {children}
      </motion.div>
    </dialog>
  )
}
