import Svg, { Circle, Line, Path, Rect } from 'react-native-svg'

/** The existing web study bot, drawn with native SVG elements. */
export function StudyBotAvatar({ size = 42 }: { size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 64 64">
    <Line x1="32" y1="9" x2="32" y2="18" stroke="#E0E7FF" strokeWidth={3} strokeLinecap="round"/>
    <Circle cx="32" cy="8" r="4.5" fill="#38BDF8"/>
    <Rect x="9" y="26" width="5" height="12" rx="2.5" fill="#BAE6FD"/><Rect x="50" y="26" width="5" height="12" rx="2.5" fill="#BAE6FD"/>
    <Rect x="13" y="18" width="38" height="30" rx="12" fill="#FFFFFF"/>
    <Rect x="18" y="23" width="28" height="20" rx="8" fill="#172B4D"/>
    <Circle cx="26" cy="31.5" r="3.2" fill="#38BDF8"/><Circle cx="38" cy="31.5" r="3.2" fill="#38BDF8"/>
    <Path d="M27 37.5Q32 41.5 37 37.5" stroke="#A5B4FC" strokeWidth={2.2} strokeLinecap="round" fill="none"/>
  </Svg>
}
