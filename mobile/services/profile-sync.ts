export type SettledProfileData<T extends readonly unknown[]> = {
  values: { [K in keyof T]: T[K] | undefined }
  errors: string[]
}

/** Keep successful backend sections available when another profile endpoint fails. */
export async function settleProfileData<T extends readonly unknown[]>(
  requests: { [K in keyof T]: Promise<T[K]> },
): Promise<SettledProfileData<T>> {
  const results = await Promise.allSettled(requests)
  const values = results.map(result => result.status === 'fulfilled' ? result.value : undefined) as SettledProfileData<T>['values']
  const errors = results.flatMap(result => result.status === 'rejected'
    ? [result.reason instanceof Error ? result.reason.message : 'Some profile data could not be refreshed.']
    : [])
  return { values, errors: [...new Set(errors)] }
}
