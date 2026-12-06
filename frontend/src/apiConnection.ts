import { useEffect, useState } from 'react'
import { apiRequest } from './api'

export async function probeApiConnection(timeoutMs = 4000): Promise<boolean> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const result = await apiRequest<{ status: string; database: string }>('/health/ready', { signal: controller.signal })
    return result?.status === 'ready' && result.database === 'ok'
  } catch { return false }
  finally { clearTimeout(timeout) }
}

export function useApiConnection() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine)
  useEffect(() => {
    let live = true, checking = false, version = 0
    const check = async () => {
      if (checking) return
      checking = true
      const checkedVersion = version
      const reachable = await probeApiConnection()
      checking = false
      if (live && checkedVersion === version) setOnline(reachable)
    }
    const connected = () => { version += 1; if (live) setOnline(true) }
    const visibility = () => { if (document.visibilityState === 'visible') void check() }
    void check()
    const timer = window.setInterval(() => { void check() }, 15000)
    window.addEventListener('online', check); window.addEventListener('offline', check)
    window.addEventListener('focus', check); window.addEventListener('cloudpath:api-connected', connected)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      live = false; window.clearInterval(timer)
      window.removeEventListener('online', check); window.removeEventListener('offline', check)
      window.removeEventListener('focus', check); window.removeEventListener('cloudpath:api-connected', connected)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  return online
}
