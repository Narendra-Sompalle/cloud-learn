import { BROWSER_APP_WIDTH, NATIVE_APP_WIDTH } from '@/hooks/useAppWidth'
import { Platform, StyleSheet, View, type ViewProps } from 'react-native'
/** The separate mobile app keeps one readable canvas in a desktop browser. */
export function AppFrame({ children }: ViewProps) {
  return <View style={styles.stage}><View testID="mobile-app-frame" style={[styles.frame, Platform.OS === 'web' && styles.browser]}>{children}</View></View>
}
const styles = StyleSheet.create({ stage: { flex: 1, backgroundColor: '#E9EEF5', alignItems: 'center' }, frame: { flex: 1, width: '100%', maxWidth: NATIVE_APP_WIDTH, backgroundColor: '#F7F9FC', overflow: 'hidden' }, browser: { maxWidth: BROWSER_APP_WIDTH, borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, borderColor: '#DCE4EF', boxShadow: '0 0 60px rgba(35, 58, 86, 0.08)' } })
