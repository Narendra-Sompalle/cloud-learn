import { StyleSheet, View } from 'react-native'
import { MobileHeader } from './MobileHeader'
export function HeaderBar(props: Parameters<typeof MobileHeader>[0]) {
  return <View style={s.wrap}><MobileHeader {...props}/></View>
}
const s = StyleSheet.create({ wrap: { paddingHorizontal: 20, backgroundColor: '#FFFFFF', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#E6EBF2' } })
