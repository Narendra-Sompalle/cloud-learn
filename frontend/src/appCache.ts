/** Remove this app's production worker when using Vite's development server. */
export async function clearDevelopmentAppCache(
  workers: Pick<ServiceWorkerContainer, 'getRegistrations' | 'controller'>,
  storage: Pick<CacheStorage, 'keys' | 'delete'>,
): Promise<boolean> {
  const isCloudpath = (worker: ServiceWorker | null | undefined) => Boolean(worker && new URL(worker.scriptURL).pathname === '/sw.js')
  const registrations = await workers.getRegistrations()
  const appWorkers = registrations.filter(row => isCloudpath(row.active) || isCloudpath(row.waiting) || isCloudpath(row.installing))
  const controlled = isCloudpath(workers.controller)
  const removed = await Promise.all(appWorkers.map(row => row.unregister()))
  const keys = await storage.keys()
  await Promise.all(keys.filter(key => key.startsWith('cloudpath-app-shell-')).map(key => storage.delete(key)))
  return controlled && removed.some(Boolean)
}
