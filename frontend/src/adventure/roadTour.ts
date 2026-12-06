type TourLeg = { from: number; to: number; duration: number }
export type RoadTour = {
  startedAt: number
  legs: TourLeg[]
  duration: number
  destination: number
}

const clamp = (value: number) => Math.max(0, Math.min(1, value))

/** Preview every stop, then bring the explorer back to the learner's real progress. */
export function createRoadTour(
  from: number,
  firstStop: number,
  lastStop: number,
  currentStop: number,
  startedAt: number,
  roadLength: number,
): RoadTour {
  const legs: TourLeg[] = []
  const add = (start: number, end: number, maximum: number) => {
    if (Math.abs(end - start) < 0.000001) return
    legs.push({
      from: clamp(start),
      to: clamp(end),
      duration: Math.min(
        maximum,
        Math.max(1000, ((Math.abs(end - start) * roadLength) / 260) * 1000),
      ),
    })
  }
  add(from, firstStop, 1400)
  add(firstStop, lastStop, 24000)
  add(lastStop, currentStop, 2400)
  return {
    startedAt,
    legs,
    duration: legs.reduce((sum, leg) => sum + leg.duration, 0),
    destination: clamp(currentStop),
  }
}

export function sampleRoadTour(tour: RoadTour, now: number) {
  let elapsed = Math.max(0, now - tour.startedAt)
  for (const leg of tour.legs) {
    if (elapsed < leg.duration) {
      const progress = elapsed / leg.duration
      // Ease at the start/end of each leg without chasing a moving target.
      const eased = progress * progress * (3 - 2 * progress)
      return {
        fraction: leg.from + (leg.to - leg.from) * eased,
        finished: false,
      }
    }
    elapsed -= leg.duration
  }
  return { fraction: tour.destination, finished: true }
}

/** Page coordinates only: scrolling the page must not feed back into the camera target. */
export function tourCameraTop(
  roadPageTop: number,
  characterY: number,
  headerBottom: number,
  viewportHeight: number,
  pageHeight: number,
) {
  const focusY = headerBottom + (viewportHeight - headerBottom) * 0.62
  return Math.max(
    0,
    Math.min(pageHeight - viewportHeight, roadPageTop + characterY - focusY),
  )
}
