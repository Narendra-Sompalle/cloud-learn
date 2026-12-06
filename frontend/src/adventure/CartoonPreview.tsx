import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'
import { drawMotorcycleTourer25D, drawStudentRunner25D } from './cartoonEngine'
import { useCartoon } from './CartoonState'

export default function CartoonPreview({
  className = '',
  size = 140,
}: {
  className?: string
  size?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const { mode, traits, portrait, aiSprite, useAi } = useCartoon()
  const reduced = useReducedMotion()
  useEffect(() => {
    const canvas = ref.current,
      ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    let frame = 0
    const start = performance.now()
    const render = (now: number) => {
      const t = reduced ? 0 : (now - start) / 1000,
        dpr = Math.min(devicePixelRatio || 1, 2)
      const { width, height } = canvas.getBoundingClientRect()
      if (
        canvas.width !== Math.round(width * dpr) ||
        canvas.height !== Math.round(height * dpr)
      ) {
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
      }
      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = 'rgba(91,92,230,.15)'
      ctx.beginPath()
      ctx.ellipse(width / 2, height * 0.92, 26, 5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.translate(width / 2, height * 0.9 - Math.abs(Math.sin(t * 5)) * 5)
      const scale = (height / 128) * 1.13
      ctx.scale(scale, scale)
      ctx.rotate(Math.sin(t * 3) * 0.08)
      const options = {
        time: t,
        isMoving: !reduced,
        celebrateProgress: 0,
        traits,
        nonAiPortraitCanvas: portrait,
        aiImage: aiSprite,
        useAiHead: useAi,
        isNight: false,
      }
      if (mode === 'motorcycle') drawMotorcycleTourer25D(ctx, options)
      else drawStudentRunner25D(ctx, options)
      ctx.restore()
      if (!reduced) frame = requestAnimationFrame(render)
    }
    frame = requestAnimationFrame(render)
    const observer = reduced
      ? new ResizeObserver(() => {
          cancelAnimationFrame(frame)
          frame = requestAnimationFrame(render)
        })
      : null
    observer?.observe(canvas)
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [mode, traits, portrait, aiSprite, useAi, reduced])
  return (
    <canvas
      ref={ref}
      className={`cp-cartoon-preview ${className}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label="Your animated cartoon explorer"
    />
  )
}
