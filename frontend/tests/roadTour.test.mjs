import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: new URL('../vite.config.ts', import.meta.url).pathname,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
})
after(() => vite.close())
const { createRoadTour, sampleRoadTour, tourCameraTop } =
  await vite.ssrLoadModule('/src/adventure/roadTour.ts')

test('a new learner tours the entire road and returns to their first lesson without visiting the clipped road edge', () => {
  const tour = createRoadTour(0.12, 0.12, 0.86, 0.12, 1000, 1200)
  const frames = Array.from(
    { length: Math.ceil(tour.duration / 16) + 1 },
    (_, index) => sampleRoadTour(tour, 1000 + index * 16),
  )
  assert.equal(frames[0].fraction, 0.12)
  assert.ok(
    Math.max(...frames.map((frame) => frame.fraction)) > 0.859,
    'The tour reaches the final stop even when it is locked',
  )
  assert.ok(
    frames.every((frame) => frame.fraction >= 0.12 && frame.fraction <= 0.86),
    'The character stays between the actual stops',
  )
  assert.deepEqual(sampleRoadTour(tour, 1000 + tour.duration), {
    fraction: 0.12,
    finished: true,
  })
})

test('a returning learner starts at their current position and finishes at their earned progress', () => {
  const tour = createRoadTour(0.48, 0.1, 0.9, 0.48, 0, 2200)
  assert.equal(sampleRoadTour(tour, 0).fraction, 0.48)
  assert.ok(sampleRoadTour(tour, 600).fraction < 0.48)
  const frames = Array.from({ length: 501 }, (_, index) =>
    sampleRoadTour(tour, (index * tour.duration) / 500),
  )
  assert.ok(Math.min(...frames.map((frame) => frame.fraction)) < 0.101)
  assert.ok(Math.max(...frames.map((frame) => frame.fraction)) > 0.899)
  assert.deepEqual(sampleRoadTour(tour, tour.duration + 10000), {
    fraction: 0.48,
    finished: true,
  })
})

test('a one-stop tour stays at the lesson and finishes immediately', () => {
  const tour = createRoadTour(0.3, 0.3, 0.3, 0.3, 500, 380)
  assert.equal(tour.duration, 0)
  assert.deepEqual(sampleRoadTour(tour, 500), { fraction: 0.3, finished: true })
})

test('long courses use a longer bounded preview rather than stopping on a fixed button timer', () => {
  const short = createRoadTour(0.1, 0.1, 0.9, 0.1, 0, 1200)
  const long = createRoadTour(0.01, 0.01, 0.99, 0.01, 0, 20000)
  assert.ok(long.duration > short.duration)
  assert.equal(sampleRoadTour(long, 6500).finished, false)
  assert.ok(long.duration <= 30000)
  assert.equal(sampleRoadTour(long, long.duration).finished, true)
})

test('the tour camera follows page coordinates with space for the header and clamps to page edges', () => {
  assert.equal(tourCameraTop(400, 120, 80, 1000, 4000), 0)
  const middle = tourCameraTop(400, 1500, 80, 1000, 4000)
  assert.ok(middle > 0 && middle < 3000)
  const footY = 400 + 1500 - middle
  assert.ok(footY > 80 + 110 && footY < 1000 - 60)
  assert.equal(tourCameraTop(400, 4000, 80, 1000, 4000), 3000)
  assert.equal(tourCameraTop(0, 120, 80, 1000, 500), 0)
})
