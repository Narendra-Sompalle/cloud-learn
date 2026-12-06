import { useEffect, useRef, type RefObject } from 'react'
import { useReducedMotion } from 'framer-motion'
import { useCartoon } from './CartoonState'
import { drawMotorcycleTourer25D, drawStudentRunner25D } from './cartoonEngine'
import { visibleRoadWindow } from './roadWindow'
import {
  createRoadTour,
  sampleRoadTour,
  tourCameraTop,
  type RoadTour,
} from './roadTour'

function fractionAtY(path: SVGPathElement, y: number) {
  const length = path.getTotalLength()
  let low = 0,
    high = 1
  for (let i = 0; i < 22; i++) {
    const mid = (low + high) / 2
    if (path.getPointAtLength(mid * length).y < y) low = mid
    else high = mid
  }
  return (low + high) / 2
}

export default function RoadCharacter({
  stage,
  svg,
  road,
  targetY,
  night,
  touring,
  firstY,
  lastY,
  onTourEnd,
}: {
  stage: RefObject<HTMLDivElement>
  svg: RefObject<SVGSVGElement>
  road: RefObject<SVGPathElement>
  targetY: number
  night: boolean
  touring: boolean
  firstY: number
  lastY: number
  onTourEnd: () => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const state = useRef({
    fraction: 0,
    target: 0,
    initialized: false,
    celebrate: 0,
    facing: 1,
    parking: 1,
    tour: null as RoadTour | null,
    cameraOffset: null as number | null,
  })
  const { mode, traits, portrait, aiSprite, useAi } = useCartoon()
  const reduced = useReducedMotion()
  useEffect(() => {
    const path = road.current
    if (!path) return
    if (path.getTotalLength() <= 0) return
    state.current.target = fractionAtY(path, targetY)
    if (!state.current.initialized) {
      state.current.fraction = state.current.target
      state.current.initialized = true
    }
  }, [road, targetY])
  useEffect(() => {
    if (!touring) return
    const path = road.current
    if (!path || reduced) {
      onTourEnd()
      return
    }
    const current = state.current
    current.cameraOffset = null
    current.tour = createRoadTour(
      current.fraction,
      fractionAtY(path, firstY),
      fractionAtY(path, lastY),
      current.target,
      performance.now(),
      path.getTotalLength(),
    )
    const cancel = () => {
      current.tour = null
      current.fraction = current.target
      current.parking = 1
      onTourEnd()
    }
    const pointer = (event: PointerEvent) => {
      if (
        !(event.target instanceof Element) ||
        !event.target.closest('[data-road-tour-toggle]')
      )
        cancel()
    }
    const key = (event: KeyboardEvent) => {
      if (
        event.key === ' ' &&
        event.target instanceof Element &&
        event.target.closest('[data-road-tour-toggle]')
      )
        return
      if (
        [
          'Escape',
          'ArrowUp',
          'ArrowDown',
          'PageUp',
          'PageDown',
          'Home',
          'End',
          ' ',
        ].includes(event.key)
      )
        cancel()
    }
    const visibility = () => {
      if (document.hidden) cancel()
    }
    window.addEventListener('wheel', cancel, { passive: true })
    window.addEventListener('touchmove', cancel, { passive: true })
    window.addEventListener('pointerdown', pointer, { passive: true })
    window.addEventListener('keydown', key)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      current.tour = null
      window.removeEventListener('wheel', cancel)
      window.removeEventListener('touchmove', cancel)
      window.removeEventListener('pointerdown', pointer)
      window.removeEventListener('keydown', key)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [road, touring, firstY, lastY, reduced, onTourEnd])
  useEffect(() => {
    const surface = canvas.current,
      ctx = surface?.getContext('2d'),
      parent = stage.current,
      vector = svg.current,
      path = road.current
    if (!surface || !ctx || !parent || !vector || !path) return
    const length = path.getTotalLength()
    let frame = 0,
      last = performance.now()
    const render = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      const current = state.current
      const previous = current.fraction
      const tour = current.tour
      if (tour && !reduced) {
        const sample = sampleRoadTour(tour, now)
        current.fraction = sample.fraction
        if (sample.finished) {
          current.tour = null
          onTourEnd()
        }
      } else if (reduced) current.fraction = current.target
      else {
        const difference = current.target - current.fraction
        current.fraction +=
          Math.sign(difference) *
          Math.min(
            Math.abs(difference),
            (mode === 'motorcycle' ? 0.27 : 0.18) * dt,
          )
      }
      const difference = current.fraction - previous
      const moving = !reduced && (!!tour || Math.abs(difference) > 0.000001)
      if (moving) {
        current.celebrate = 1.1
      } else current.celebrate = Math.max(0, current.celebrate - dt)
      current.parking = reduced
        ? 1
        : current.parking +
          ((moving ? 0 : 1) - current.parking) * (1 - Math.exp(-12 * dt))
      const rect = parent.getBoundingClientRect()
      const matrix = path.getScreenCTM()
      if (!matrix || length <= 0) return
      const point = path.getPointAtLength(length * current.fraction)
      const ahead = path.getPointAtLength(
        Math.max(
          0,
          Math.min(
            length,
            length * current.fraction + (difference >= 0 ? 8 : -8),
          ),
        ),
      )
      const local = vector.createSVGPoint(),
        next = vector.createSVGPoint()
      local.x = point.x
      local.y = point.y
      next.x = ahead.x
      next.y = ahead.y
      const screen = local.matrixTransform(matrix),
        future = next.matrixTransform(matrix)
      const roadY = screen.y - rect.top
      if (tour && !reduced) {
        const desired = tourCameraTop(
          window.scrollY + rect.top,
          roadY,
          document.querySelector('.adv-header')?.getBoundingClientRect().bottom ?? 0,
          window.innerHeight,
          document.documentElement.scrollHeight,
        )
        current.cameraOffset ??= window.scrollY - desired
        const progress = Math.min(1, (now - tour.startedAt) / 800)
        const ease = progress * progress * (3 - 2 * progress)
        window.scrollTo({ top: desired + current.cameraOffset * (1 - ease), behavior: 'instant' })
      }
      const visible = visibleRoadWindow(
        parent.getBoundingClientRect().top,
        parent.clientHeight,
        window.innerHeight,
      )
      const width = parent.clientWidth,
        height = visible.height,
        dpr = Math.min(devicePixelRatio || 1, 2)
      if (
        surface.width !== Math.round(width * dpr) ||
        surface.height !== Math.round(height * dpr)
      ) {
        surface.width = Math.round(width * dpr)
        surface.height = Math.round(height * dpr)
      }
      surface.style.top = `${visible.top}px`
      surface.style.height = `${height}px`
      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, width, height)
      {
        const direction = screen.x - rect.left >= width * 0.5 - 1 ? 1 : -1
        const x = Math.max(
          32,
          Math.min(
            width - 32,
            screen.x - rect.left + direction * current.parking * 64,
          ),
        )
        const stageY = roadY + current.parking * 18
        const y = stageY - visible.top
        current.facing =
          moving && Math.abs(future.x - screen.x) > 0.25
            ? future.x > screen.x
              ? 1
              : -1
            : direction > 0
              ? -1
              : 1
        ctx.fillStyle = 'rgba(15,23,42,.2)'
        ctx.beginPath()
        ctx.ellipse(x, y, mode === 'motorcycle' ? 28 : 15, 5, 0, 0, Math.PI * 2)
        ctx.fill()
        ctx.translate(x, y)
        ctx.scale(current.facing * 0.64, 0.64)
        const options = {
          time: reduced ? 0 : now / 1000,
          isMoving: moving,
          isNight: night,
          celebrateProgress:
            current.celebrate > 0 ? 1 - current.celebrate / 1.1 : 0,
          traits,
          nonAiPortraitCanvas: portrait,
          aiImage: aiSprite,
          useAiHead: useAi,
        }
        if (mode === 'motorcycle') drawMotorcycleTourer25D(ctx, options)
        else drawStudentRunner25D(ctx, options)
      }
      ctx.restore()
      if (!reduced) frame = requestAnimationFrame(render)
    }
    frame = requestAnimationFrame(render)
    const redraw = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(render)
    }
    const observer = reduced ? new ResizeObserver(redraw) : null
    observer?.observe(parent)
    if (reduced) {
      window.addEventListener('scroll', redraw, { passive: true })
      window.addEventListener('resize', redraw)
    }
    return () => {
      cancelAnimationFrame(frame)
      observer?.disconnect()
      if (reduced) {
        window.removeEventListener('scroll', redraw)
        window.removeEventListener('resize', redraw)
      }
    }
  }, [
    stage,
    svg,
    road,
    mode,
    traits,
    portrait,
    aiSprite,
    useAi,
    night,
    reduced,
    targetY,
    onTourEnd,
  ])
  return (
    <canvas
      ref={canvas}
      className="cp-road-character"
      role="img"
      aria-label="Your cartoon explorer on the winding course road"
    />
  )
}
