import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { useVideoPlayer, VideoView, type VideoPlayerStatus } from 'expo-video'
import { useAppActive } from '@/hooks/useAppActive'
import { prepareLessonVideo, videoUrl } from '@/services/lesson-video'
import type { LessonMedia } from '@/domain/lesson-document'
import { MotionPressable as Pressable } from './Motion'

export function LessonVideo({ media, paused = false }: { media: LessonMedia; paused?: boolean }) {
  const [started, setStarted] = useState(false), [attempt, setAttempt] = useState(0), [error, setError] = useState('')
  const sources = useMemo(() => [...media.sources].sort((a, b) => Number(/mp4|m4v|m3u8/i.test(b.type ?? b.url.slice(0, 100))) - Number(/mp4|m4v|m3u8/i.test(a.type ?? a.url.slice(0, 100)))), [media.sources])
  const source = sources[attempt % Math.max(1, sources.length)]?.url
  const external = source && !source.startsWith('data:') ? videoUrl(source) : undefined
  const open = async () => {
    if (!external) return
    try { await Linking.openURL(external) } catch { setError('Could not open this video. Check your connection and try again.') }
  }
  return <View testID={`lesson-video-${media.id}`} style={s.card}>
    <Text accessibilityRole="header" style={s.title}>{media.title}</Text>
    {media.kind === 'external' ? <><Text style={s.copy}>This video is hosted outside Cloud Learning.</Text><Pressable accessibilityRole="link" accessibilityLabel={`Open ${media.title}`} disabled={!external} onPress={() => void open()} style={s.play}><Text style={s.playText}>{external ? 'Open video ↗' : 'Video link unavailable'}</Text></Pressable></> : started && source ? <VideoPlayback key={`${media.id}:${attempt}`} source={source} paused={paused} onError={setError}/> : <Pressable accessibilityRole="button" accessibilityLabel={`Play ${media.title}`} disabled={!source || !videoUrl(source)} onPress={() => { setError(''); setStarted(true) }} style={s.preview}><Text style={s.triangle}>▶</Text><Text style={s.previewText}>{source && videoUrl(source) ? 'Play lesson video' : 'Video source unavailable'}</Text></Pressable>}
    {error ? <View><Text accessibilityRole="alert" style={s.error}>{error}</Text><Pressable accessibilityRole="button" accessibilityLabel={`Retry ${media.title}`} onPress={() => { setError(''); if (media.kind === 'external') { void open(); return }; setStarted(true); setAttempt(value => value + 1) }} style={s.retry}><Text style={s.link}>{sources.length > 1 ? 'Try another video format' : 'Try video again'}</Text></Pressable>{external && media.kind === 'video' ? <Pressable accessibilityRole="link" onPress={() => void open()} style={s.retry}><Text style={s.link}>Open video separately ↗</Text></Pressable> : null}</View> : null}
  </View>
}

function VideoPlayback({ source, paused, onError }: { source: string; paused: boolean; onError: (message: string) => void }) {
  const [uri, setUri] = useState<string>()
  useEffect(() => {
    let live = true, dispose: (() => void) | undefined
    void prepareLessonVideo(source).then(result => { dispose = result.dispose; if (live) setUri(result.uri); else dispose() }).catch(reason => { if (live) onError(reason instanceof Error ? reason.message : 'Could not open this lesson video.') })
    return () => { live = false; dispose?.() }
  }, [source, onError])
  return uri ? <NativeVideo uri={uri} paused={paused} onError={onError}/> : <View style={s.loading}><ActivityIndicator accessibilityLabel="Preparing lesson video" color="#FFFFFF"/></View>
}
function NativeVideo({ uri, paused, onError }: { uri: string; paused: boolean; onError: (message: string) => void }) {
  const active = useAppActive()
  const source = useMemo(() => ({ uri, ...(uri.includes('.m3u8') ? { contentType: 'hls' as const } : {}) }), [uri])
  const player = useVideoPlayer(source, instance => { instance.loop = false })
  const started = useRef(false)
  const [status, setStatus] = useState<VideoPlayerStatus>(player.status)
  const pause = useCallback(() => { try { player.pause() } catch { /* player already released */ } }, [player])
  useFocusEffect(useCallback(() => pause, [pause]))
  useEffect(() => {
    if (paused || !active) { pause(); return }
    if (!started.current) { started.current = true; player.play() }
  }, [player, paused, active, pause])
  useEffect(() => {
    const subscription = player.addListener('statusChange', event => {
      setStatus(event.status)
      if (event.status === 'error') onError('This video could not play. Check your connection or try another available format.')
    })
    if (player.status === 'error') onError('This video could not play. Check your connection or try another available format.')
    return () => subscription.remove()
  }, [player, onError])
  return <View style={s.playerWrap}><VideoView testID="lesson-native-video" player={player} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} style={s.player}/>{status === 'loading' ? <View pointerEvents="none" style={s.buffer}><ActivityIndicator accessibilityLabel="Loading lesson video" color="#FFFFFF"/></View> : null}</View>
}
const s = StyleSheet.create({ card: { marginVertical: 20, borderWidth: 1, borderColor: '#DEE7F1', borderRadius: 16, padding: 12, backgroundColor: '#F5F8FC' }, title: { color: '#2C4564', fontSize: 15, lineHeight: 22, fontWeight: '700', marginBottom: 10 }, copy: { color: '#75859A', fontSize: 12, lineHeight: 20, marginBottom: 8 }, preview: { aspectRatio: 16 / 9, backgroundColor: '#233E5F', borderRadius: 12, alignItems: 'center', justifyContent: 'center', gap: 10 }, triangle: { color: '#FFFFFF', fontSize: 32 }, previewText: { color: '#D8E9FA', fontSize: 13, fontWeight: '600' }, play: { minHeight: 46, borderRadius: 12, backgroundColor: '#2E95DF', alignItems: 'center', justifyContent: 'center' }, playText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' }, loading: { aspectRatio: 16 / 9, backgroundColor: '#233E5F', borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, playerWrap: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#13283F' }, player: { width: '100%', aspectRatio: 16 / 9 }, buffer: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' }, error: { color: '#AD4B43', fontSize: 12, lineHeight: 20, marginTop: 10 }, retry: { minHeight: 44, alignItems: 'center', justifyContent: 'center' }, link: { color: '#2C80BB', fontSize: 12, fontWeight: '600' } })
