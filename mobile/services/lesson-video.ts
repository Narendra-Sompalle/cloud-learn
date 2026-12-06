import { Platform } from 'react-native'
import { File, Paths } from 'expo-file-system'
import { assetUrl } from './api'

const embeddedVideo = /^data:video\/(mp4|webm|ogg|quicktime|x-m4v);base64,([a-z\d+/=\s]+)$/i
export function videoUrl(raw?: string) {
  if (!raw) return undefined
  return embeddedVideo.test(raw) ? raw : assetUrl(raw)
}

/** iOS/Android players read embedded course video bytes from a temporary file. */
export async function prepareLessonVideo(raw: string): Promise<{ uri: string; dispose: () => void }> {
  const uri = videoUrl(raw)
  if (!uri) throw new Error('The lesson video address is unavailable.')
  const data = embeddedVideo.exec(uri)
  if (!data || Platform.OS === 'web') return { uri, dispose: () => {} }
  const extension = data[1].toLowerCase() === 'quicktime' ? 'mov' : data[1].toLowerCase() === 'x-m4v' ? 'm4v' : data[1].toLowerCase()
  const file = new File(Paths.cache, `cloudpath-lesson-${Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`)
  const dispose = () => { try { if (file.exists) file.delete() } catch { /* already released */ } }
  try { await file.write(data[2].replace(/\s/g, ''), { encoding: 'base64' }); return { uri: file.uri, dispose } }
  catch { dispose(); throw new Error('Could not prepare this lesson video. Check the available space and try again.') }
}
