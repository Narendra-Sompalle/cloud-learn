import Svg, { Defs, LinearGradient, Stop, Circle, Path, G, Rect } from 'react-native-svg'

/** The existing web hero artwork, rendered with native SVG primitives. */
export function LandingRobot() {
  return <Svg fill="none" width="100%" height="100%" viewBox="0 0 560 440">
    
    <Defs>
      <LinearGradient id="robot-orb" x1="90" y1="50" x2="465" y2="390" gradientUnits="userSpaceOnUse"><Stop stopColor="#DDF3FF"/><Stop offset="0.53" stopColor="#C7D8FF"/><Stop offset="1" stopColor="#D9D2FF"/></LinearGradient>
      <LinearGradient id="robot-accent" x1="226" y1="80" x2="348" y2="218" gradientUnits="userSpaceOnUse"><Stop stopColor="#39A9EA"/><Stop offset="1" stopColor="#665BE8"/></LinearGradient>
      <LinearGradient id="robot-laptop" x1="206" y1="325" x2="414" y2="400" gradientUnits="userSpaceOnUse"><Stop stopColor="#1C3154"/><Stop offset="1" stopColor="#304E7B"/></LinearGradient>
      
    </Defs>
    <Circle cx="284" cy="225" r="177" fill="url(#robot-orb)"/>
    <Circle cx="284" cy="225" r="153" stroke="#fff" strokeOpacity=".52" strokeWidth="1.5" strokeDasharray="5 9"/>
    <Path d="M63 327c57-41 100-42 143-8M381 94c38-20 76-17 108 8" stroke="#fff" strokeOpacity=".7" strokeWidth="3" strokeLinecap="round"/>
    <G>
      <Rect x="35" y="126" width="154" height="100" rx="15" fill="#fff" stroke="#E1EAF5"/>
      <Circle cx="57" cy="150" r="9" fill="#E7F5FF"/><Path d="M53 150h8M57 146v8" stroke="#2997DF" strokeWidth="1.8" strokeLinecap="round"/>
      <Rect x="74" y="145" width="79" height="7" rx="3.5" fill="#263854"/>
      <Rect x="52" y="169" width="46" height="39" rx="8" fill="#DDEEFF"/><Path d="M65 189l7-7 7 5 9-10" stroke="#329DE2" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      <Rect x="108" y="172" width="58" height="5" rx="2.5" fill="#D5DDEA"/><Rect x="108" y="184" width="48" height="5" rx="2.5" fill="#D5DDEA"/><Rect x="108" y="196" width="37" height="5" rx="2.5" fill="#D5DDEA"/>
    </G>
    <G>
      <Rect x="374" y="104" width="146" height="87" rx="15" fill="#fff" stroke="#E1EAF5"/>
      <Circle cx="399" cy="131" r="12" fill="#E9F7F0"/><Path d="m394 131 4 4 7-8" stroke="#24A477" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
      <Rect x="420" y="126" width="76" height="7" rx="3.5" fill="#263854"/><Rect x="391" y="155" width="105" height="5" rx="2.5" fill="#D5DDEA"/><Rect x="391" y="169" width="72" height="5" rx="2.5" fill="#D5DDEA"/>
    </G>
    <G>
      <G><Path d="M226 265c-24 8-39 26-50 53l-17 40 24 11 25-43 31-22" fill="#F8FBFF" stroke="#314563" strokeWidth="7" strokeLinejoin="round"/><Circle cx="162" cy="359" r="14" fill="#DCEAF7" stroke="#314563" strokeWidth="6"/></G>
      <G><Path d="M354 264c27 8 42 25 53 51l17 39-24 12-25-43-31-21" fill="#F8FBFF" stroke="#314563" strokeWidth="7" strokeLinejoin="round"/><Circle cx="426" cy="357" r="14" fill="#DCEAF7" stroke="#314563" strokeWidth="6"/></G>
      <Path d="M252 226h66v38h-66z" fill="#DDE8F3" stroke="#314563" strokeWidth="6"/>
      <Rect x="202" y="250" width="176" height="132" rx="42" fill="#F8FBFF" stroke="#314563" strokeWidth="7"/>
      <Path d="M224 276c17-17 43-24 66-24h1v130h-47c-16 0-29-13-29-29v-49c0-11 3-20 9-28Z" fill="#fff"/>
      <Path d="M286 277h63" stroke="#D8E5F3" strokeWidth="6" strokeLinecap="round"/>
      <Rect x="256" y="295" width="63" height="9" rx="4.5" fill="#D9EFFF"/><Rect x="256" y="313" width="46" height="8" rx="4" fill="#E5E1FF"/>
      <Path d="M278 250v-17" stroke="#314563" strokeWidth="6" strokeLinecap="round"/><Circle cx="278" cy="226" r="8" fill="#39A9EA" stroke="#314563" strokeWidth="5"/>
      <G>
        <Rect x="218" y="104" width="149" height="135" rx="47" fill="#F9FBFF" stroke="#314563" strokeWidth="7"/>
        <Path d="M256 108h73c-8 14-12 27-12 40h-70c0-15 3-28 9-40Z" fill="url(#robot-accent)"/>
        <Path d="M257 108h72" stroke="#fff" strokeOpacity=".62" strokeWidth="3" strokeLinecap="round"/>
        <Circle cx="263" cy="174" r="8" fill="#39A9EA"/><Circle cx="322" cy="174" r="8" fill="#665BE8"/>
        <Path d="M271 204c8 12 27 12 35 0" stroke="#314563" strokeWidth="6" strokeLinecap="round"/>
        <Path d="M218 153c-15 0-22 10-22 25s7 25 22 25M367 153c15 0 22 10 22 25s-7 25-22 25" fill="#DCEAF7" stroke="#314563" strokeWidth="6"/>
        <Rect x="201" y="166" width="12" height="25" rx="6" fill="#39A9EA"/><Rect x="372" y="166" width="12" height="25" rx="6" fill="#665BE8"/>
      </G>
    </G>
    <G>
      <Path d="M202 337h161l23 57H181l21-57Z" fill="url(#robot-laptop)" stroke="#243955" strokeWidth="5" strokeLinejoin="round"/>
      <Path d="M214 347h132l13 35H201l13-35Z" fill="#F8FBFF"/>
      <Path d="M226 359h55" stroke="#39A9EA" strokeWidth="5" strokeLinecap="round"/><Path d="M226 371h39" stroke="#A9B8CE" strokeWidth="4" strokeLinecap="round"/><Circle cx="333" cy="362" r="7" fill="#665BE8"/>
      <Path d="M172 395h228l-12 13H184l-12-13Z" fill="#D7E3F0" stroke="#314563" strokeWidth="4" strokeLinejoin="round"/>
    </G>
    <G><Path d="M455 252v18M446 261h18" stroke="#fff" strokeWidth="3" strokeLinecap="round"/><Circle cx="112" cy="278" r="4" fill="#fff"/><Circle cx="447" cy="320" r="3" fill="#39A9EA"/></G>
  </Svg>
}
