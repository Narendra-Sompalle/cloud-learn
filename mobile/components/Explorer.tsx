import Svg, { Path, Circle, Rect, G } from 'react-native-svg'

/** Native explorer uses the orange cap, glasses and blue backpack from the web journey. */
export function Explorer({ size = 62, celebrate = false }: { size?: number; celebrate?: boolean }) {
  return <Svg width={size} height={size * 1.4} viewBox="0 0 64 90">
    <Path d="m25 61-8 17 9 4 11-17m1-3 8 15 10-5-10-16" fill="#253654" stroke="#17243D" strokeWidth="2" />
    <Path d="m17 77-5 7 14 3 2-6m17-7 3 8 13-7-6-6" fill="#F8F8FC" stroke="#24334F" strokeWidth="2"/><Path d="m13 84 13 3m23-5 12-7" stroke="#F57C22" strokeWidth="3"/>
    <Rect x="38" y="43" width="15" height="24" rx="5" fill="#2E95DF" stroke="#253654" strokeWidth="2"/>
    <Path d="m24 43 16 1 8 21-25 1Z" fill="#4048A5" stroke="#253654" strokeWidth="2"/><Path d="M29 48v15m7-14v14" stroke="#F9C431" strokeWidth="3"/>
    <Path d={celebrate ? 'M25 49 11 36 6 41 23 59m18-10 12-15 6 4-15 21' : 'm25 48-7 12 4 4 8-12m13-4 8 11-5 4-7-10'} fill="#F5BA8B" stroke="#253654" strokeWidth="2"/>
    <Circle cx="33" cy="30" r="18" fill="#F4BE96" stroke="#253654" strokeWidth="2.5"/>
    <Path d="M15 29c-3-20 38-25 37 0l-7-8-21 1-7 11" fill="#243654"/>
    <Path d="M14 21C16-2 48-3 52 21Z" fill="#E86D16" stroke="#253654" strokeWidth="2"/><Rect x="12" y="18" width="42" height="9" rx="4" fill="#F5952E" stroke="#253654" strokeWidth="2"/><Circle cx="33" cy="3" r="4" fill="#F6AA43" stroke="#253654" strokeWidth="2"/>
    <G fill="#F7F9FF" stroke="#253654" strokeWidth="2"><Rect x="17" y="27" width="14" height="11" rx="3"/><Rect x="34" y="27" width="14" height="11" rx="3"/><Path d="M31 30h3"/></G>
    <Path d="M24 30v4m17-4v4m-13 7q5 5 10-1" fill="none" stroke="#253654" strokeWidth="2" strokeLinecap="round"/>
  </Svg>
}
