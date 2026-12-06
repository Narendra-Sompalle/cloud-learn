import { settleProfileData } from '@/services/profile-sync'

describe('profile backend synchronization', () => {
  it('retains every fulfilled backend section when one endpoint fails', async () => {
    const certificateRows = [{ id: 'certificate-1' }]
    const progress = { topic_status: { 'path-1:topic-1': 'mastered' } }
    const result = await settleProfileData<[typeof certificateRows, string[], typeof progress, { streak: number }, { weekly_minutes: number }]>([
      Promise.resolve(certificateRows),
      Promise.reject(new Error('certification service unavailable')),
      Promise.resolve(progress),
      Promise.resolve({ streak: 4 }),
      Promise.resolve({ weekly_minutes: 300 }),
    ])

    expect(result.values[0]).toEqual(certificateRows)
    expect(result.values[1]).toBeUndefined()
    expect(result.values[2]).toEqual(progress)
    expect(result.values[3]).toEqual({ streak: 4 })
    expect(result.values[4]).toEqual({ weekly_minutes: 300 })
    expect(result.errors).toEqual(['certification service unavailable'])
  })
})
