import Svg, { Circle, Path, Rect } from 'react-native-svg'
type Name = 'user' | 'lock' | 'book' | 'code' | 'trophy' | 'eye' | 'eyeOff' | 'bolt' | 'flame' | 'bell' | 'chat' | 'menu' | 'swords' | 'gift' | 'settings' | 'search' | 'refresh' | 'check' | 'flag' | 'heart' | 'plus'
export function Icon({ name, size = 22, color = '#1D1B2F', filled = false }: { name: Name; size?: number; color?: string; filled?: boolean }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    {name === 'plus' ? <Path d="M12 5v14M5 12h14"/> : null}
    {name === 'heart' ? <Path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" fill={filled ? color : 'none'}/> : null}
    {name === 'check' ? <Path d="m5 12 4 4L19 6" strokeWidth={2.8}/> : null}
    {name === 'flag' ? <Path d="M5 22V3c5-4 9 4 14 0v11c-5 4-9-4-14 0"/> : null}
    {name === 'search' ? <><Circle cx="10.5" cy="10.5" r="7"/><Path d="m16 16 5 5"/></> : null}
    {name === 'refresh' ? <Path d="M20 10a8 8 0 1 0-2 8M20 4v6h-6"/> : null}
    {name === 'gift' ? <><Rect x="3" y="8" width="18" height="4" rx="1"/><Path d="M5 12v9h14v-9M12 8v13M12 8H8a3 3 0 1 1 3-3l1 3Zm0 0h4a3 3 0 1 0-3-3l-1 3Z"/></> : null}
    {name === 'settings' ? <><Path d="m9 3-1 3-3 1 1 3-2 2 2 2-1 3 3 1 1 3h6l1-3 3-1-1-3 2-2-2-2 1-3-3-1-1-3Z"/><Circle cx="12" cy="12" r="3"/></> : null}
    {name === 'chat' ? <Path d="M21 11a9 9 0 0 1-9 9H5l-4 3 1-7a9 9 0 1 1 19-5ZM7 9h10M7 13h6"/> : null}
    {name === 'menu' ? <Path d="M4 6h16M4 12h16M4 18h16"/> : null}
    {name === 'swords' ? <Path d="m3 3 2 6 12 12m4-18-2 6L7 21M3 17l4 4m10-4 4 4M3 3l6 2m12-2-6 2"/> : null}
    {name === 'bolt' ? <Path d="m13 2-9 12h7l-1 8 10-13h-7l1-7Z"/> : null}
    {name === 'flame' ? <Path d="M12 2c1 5 6 7 6 12a6 6 0 0 1-12 0c0-3 2-5 3-7 0 3 1 4 3 5 2-3 1-6 0-10Z"/> : null}
    {name === 'bell' ? <><Path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-12 0-2-2m16 2 2-2m-12 15h4"/></> : null}
    {name === 'user' ? <><Circle cx="12" cy="8" r="4"/><Path d="M4 21v-2a8 8 0 0 1 16 0v2"/></> : null}
    {name === 'lock' ? <><Rect x="5" y="10" width="14" height="11" rx="2"/><Path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/></> : null}
    {name === 'book' ? <><Path d="M12 5c-3-2-6-2-10-1v16c4-1 7-1 10 1 3-2 6-2 10-1V4c-4-1-7-1-10 1Zm0 0v16"/></> : null}
    {name === 'code' ? <Path d="m7 5-5 7 5 7m10-14 5 7-5 7M14 3l-4 18"/> : null}
    {name === 'trophy' ? <Path d="M8 3h8v6a4 4 0 0 1-8 0V3Zm0 2H3v2a5 5 0 0 0 5 5m8-7h5v2a5 5 0 0 1-5 5m-4 1v6m-5 2h10m-8-2h6"/> : null}
    {name === 'eye' || name === 'eyeOff' ? <><Path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><Circle cx="12" cy="12" r="3"/>{name === 'eyeOff' ? <Path d="m3 3 18 18"/> : null}</> : null}
  </Svg>
}
