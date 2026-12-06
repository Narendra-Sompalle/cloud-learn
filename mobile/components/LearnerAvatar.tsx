import { useState } from 'react'
import { Image, Text, View } from 'react-native'
import { assetUrl } from '@/services/api'
export function LearnerAvatar({ profileKey, name, size = 42 }: { profileKey?: string | null; name: string; size?: number }) {
  const uri = profileKey && /^[a-f0-9]{32}$/.test(profileKey) ? assetUrl(`/api/v1/learner-profiles/${profileKey}/avatar`) : undefined
  const [failed, setFailed] = useState<string>()
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#E8E6FF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>{uri && failed !== uri ? <Image accessibilityLabel={`${name}'s avatar`} source={{ uri }} style={{ width: size, height: size }} onError={() => setFailed(uri)}/> : <Text style={{ color: '#384074', fontSize: size * .4, fontWeight: '800' }}>{name.trim().slice(0, 1).toUpperCase()}</Text>}</View>
}
