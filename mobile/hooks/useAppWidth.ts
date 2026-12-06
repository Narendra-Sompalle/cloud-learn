import { Platform, useWindowDimensions } from 'react-native'
export const BROWSER_APP_WIDTH = 520
export const NATIVE_APP_WIDTH = 640
export function useAppWidth() {
  return Math.min(useWindowDimensions().width, Platform.OS === 'web' ? BROWSER_APP_WIDTH : NATIVE_APP_WIDTH)
}
