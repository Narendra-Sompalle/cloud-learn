import { useCallback, useEffect, useRef, useState } from 'react'
import { Video } from 'lucide-react'

export function useExamCamera() {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [requesting, setRequesting] = useState(false)
  const [error, setError] = useState('')
  const currentStream = useRef<MediaStream | null>(null)
  const requestVersion = useRef(0)

  const release = useCallback(() => {
    ++requestVersion.current
    currentStream.current?.getTracks().forEach(track => track.stop())
    currentStream.current = null
  }, [])

  const stop = useCallback(() => {
    release()
    setStream(null)
    setRequesting(false)
    setError('')
  }, [release])

  useEffect(() => {
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('pagehide', stop)
      release()
    }
  }, [release, stop])

  const start = async () => {
    stop()
    const version = requestVersion.current
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is unavailable in this browser. Open the exam over HTTPS or localhost.')
      return
    }
    setRequesting(true)
    try {
      const capture = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 } },
        audio: false,
      })
      if (version !== requestVersion.current) {
        capture.getTracks().forEach(track => track.stop())
        return
      }
      currentStream.current = capture
      if (!capture.getVideoTracks().some(track => track.readyState === 'live')) {
        stop()
        setError('The camera disconnected. Enable it again to continue setup.')
        return
      }
      setStream(capture)
    } catch {
      if (version === requestVersion.current) {
        setError('Could not open your camera. Check browser permissions and make sure the camera is available.')
      }
    } finally {
      if (version === requestVersion.current) setRequesting(false)
    }
  }

  useEffect(() => {
    if (!stream) return
    const tracks = stream.getVideoTracks()
    const check = () => {
      if (currentStream.current === stream && !tracks.some(track => track.readyState === 'live')) {
        stop()
        setError('Camera disconnected.')
      }
    }
    tracks.forEach(track => track.addEventListener('ended', check))
    check()
    return () => tracks.forEach(track => track.removeEventListener('ended', check))
  }, [stream, stop])

  return { stream, requesting, error, start, stop }
}

export function ExamCameraPreview({ stream, error }: { stream: MediaStream | null; error?: string }) {
  const preview = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const video = preview.current
    if (!video || !stream) return
    video.srcObject = stream
    return () => { video.srcObject = null }
  }, [stream])

  return <figure className="exam-camera-preview">
    <figcaption><Video size={15} aria-hidden="true"/> Camera preview</figcaption>
    {stream ? <video ref={preview} autoPlay muted playsInline aria-label="Live webcam preview"/>
      : <p role="status">{error || 'Camera unavailable.'}</p>}
  </figure>
}
