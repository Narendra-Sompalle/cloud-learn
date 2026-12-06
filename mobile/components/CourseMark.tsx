import { useState } from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { assetUrl, pathProvider, pathTitle } from '@/services/api'
import type { CatalogPath } from '@/types/catalog'

export function CourseMark({ path, size = 58 }: { path: CatalogPath; size?: number }) {
  const [failed, setFailed] = useState<string | undefined>()
  const cover = path.assets?.find(asset => asset.asset_type === 'cover') ?? path.assets?.find(asset => asset.asset_type === 'logo')
  const uri = assetUrl(path.image_url ?? cover?.public_url)
  const azure = /azure/i.test(`${pathProvider(path)} ${pathTitle(path)}`)
  return <View style={[styles.mark, { width: size, height: size }]}>
    {uri && failed !== uri ? <Image accessibilityLabel={`${pathTitle(path)} course badge`} source={{ uri }} resizeMode="contain" style={styles.image} onError={() => setFailed(uri)} /> : azure ? <Svg width={size * .7} height={size * .7} viewBox="0 0 48 48"><Path fill="#0078D4" d="M20 5h14L17 43H4z"/><Path fill="#50E6FF" d="M28 27h16l-4 10H23z"/></Svg> : <Text style={styles.fallback}>{pathProvider(path).slice(0, 2).toUpperCase()}</Text>}
  </View>
}
const styles = StyleSheet.create({ mark: { borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E2E4EC', alignItems: 'center', justifyContent: 'center', padding: 5 }, image: { width: '100%', height: '100%' }, fallback: { color: '#2E95DF', fontWeight: '700', fontSize: 18 } })
