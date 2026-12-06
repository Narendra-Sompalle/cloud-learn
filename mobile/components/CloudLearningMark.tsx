import { StyleSheet, Text, View } from 'react-native'
import Svg, { Path, Circle } from 'react-native-svg'

export function CloudLearningMark({ size = 40 }: { size?: number }) {
  return <View accessibilityElementsHidden style={{ width: size, height: size, borderRadius: size * .3, backgroundColor: '#2E9BE2', alignItems: 'center', justifyContent: 'center' }}>
    <Svg width={size * .76} height={size * .76} viewBox="0 0 48 48" fill="none">
    <Path d="m5.5 16.7 18.5-8 18.5 8-18.5 8-18.5-8Z" fill="#fff"/>
    <Path d="M13 20v7.1c6.9 5.1 15.1 5.1 22 0V20l-11 4.8L13 20Z" fill="#fff" fillOpacity=".94"/>
    <Path d="M42.5 17v11" stroke="#fff" strokeWidth="2.8" strokeLinecap="round"/>
    <Circle cx="42.5" cy="30.5" r="2.2" fill="#fff"/>
    <Path d="M8.5 34.5c5.8-2.4 11-2 15.5 1.3 4.5-3.3 9.7-3.7 15.5-1.3v6c-5.8-2.4-11-2-15.5 1.3-4.5-3.3-9.7-3.7-15.5-1.3v-6Z" fill="#fff"/>
    <Path d="M24 35.8v6" stroke="#2e9be2" strokeWidth="1.8" strokeLinecap="round"/>
    </Svg>
  </View>
}
export function CloudLearningWordmark({ compact = false, size }: { compact?: boolean; size?: number }) {
  return <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={.8} style={[styles.wordmark, compact && { fontSize: 18, letterSpacing: -.6 }, size != null && { fontSize: size }]}>Cloud Learning</Text>
}
const styles = StyleSheet.create({ wordmark: { color: '#171722', fontSize: 21, fontWeight: '800', letterSpacing: -1, flexShrink: 1 } })
