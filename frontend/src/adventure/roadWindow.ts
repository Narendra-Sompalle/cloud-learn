/** Keep the explorer canvas near the browser viewport, even on very long roads. */
export function visibleRoadWindow(
  stageTop: number,
  stageHeight: number,
  viewportHeight: number,
  overscan = 96,
) {
  const start = Math.max(0, Math.min(stageHeight, -stageTop - overscan))
  const end = Math.max(
    start,
    Math.min(stageHeight, viewportHeight - stageTop + overscan),
  )
  const height = Math.max(1, Math.ceil(end) - Math.floor(start))
  return {
    top: Math.min(Math.floor(start), Math.max(0, stageHeight - height)),
    height,
  }
}
