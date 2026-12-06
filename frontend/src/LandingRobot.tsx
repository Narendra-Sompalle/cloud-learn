export default function LandingRobot() {
  return <svg className="landing-robot-art" viewBox="0 0 560 440" role="img" aria-labelledby="landing-robot-title">
    <title id="landing-robot-title">A friendly robot helping with lessons and quizzes</title>
    <defs>
      <linearGradient id="robot-orb" x1="90" y1="50" x2="465" y2="390" gradientUnits="userSpaceOnUse"><stop stopColor="#DDF3FF"/><stop offset=".53" stopColor="#C7D8FF"/><stop offset="1" stopColor="#D9D2FF"/></linearGradient>
      <linearGradient id="robot-accent" x1="226" y1="80" x2="348" y2="218" gradientUnits="userSpaceOnUse"><stop stopColor="#39A9EA"/><stop offset="1" stopColor="#665BE8"/></linearGradient>
      <linearGradient id="robot-laptop" x1="206" y1="325" x2="414" y2="400" gradientUnits="userSpaceOnUse"><stop stopColor="#1C3154"/><stop offset="1" stopColor="#304E7B"/></linearGradient>
      <filter id="robot-shadow" x="100" y="60" width="370" height="370" colorInterpolationFilters="sRGB" filterUnits="userSpaceOnUse"><feDropShadow dx="0" dy="13" stdDeviation="12" floodColor="#263E76" floodOpacity=".15"/></filter>
    </defs>
    <circle cx="284" cy="225" r="177" fill="url(#robot-orb)"/>
    <circle cx="284" cy="225" r="153" stroke="#fff" strokeOpacity=".52" strokeWidth="1.5" strokeDasharray="5 9"/>
    <path d="M63 327c57-41 100-42 143-8M381 94c38-20 76-17 108 8" stroke="#fff" strokeOpacity=".7" strokeWidth="3" strokeLinecap="round"/>
    <g className="robot-info-card robot-info-left">
      <rect x="35" y="126" width="154" height="100" rx="15" fill="#fff" stroke="#E1EAF5"/>
      <circle cx="57" cy="150" r="9" fill="#E7F5FF"/><path d="M53 150h8M57 146v8" stroke="#2997DF" strokeWidth="1.8" strokeLinecap="round"/>
      <rect x="74" y="145" width="79" height="7" rx="3.5" fill="#263854"/>
      <rect x="52" y="169" width="46" height="39" rx="8" fill="#DDEEFF"/><path d="M65 189l7-7 7 5 9-10" stroke="#329DE2" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="108" y="172" width="58" height="5" rx="2.5" fill="#D5DDEA"/><rect x="108" y="184" width="48" height="5" rx="2.5" fill="#D5DDEA"/><rect x="108" y="196" width="37" height="5" rx="2.5" fill="#D5DDEA"/>
    </g>
    <g className="robot-info-card robot-info-right">
      <rect x="374" y="104" width="146" height="87" rx="15" fill="#fff" stroke="#E1EAF5"/>
      <circle cx="399" cy="131" r="12" fill="#E9F7F0"/><path d="m394 131 4 4 7-8" stroke="#24A477" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="420" y="126" width="76" height="7" rx="3.5" fill="#263854"/><rect x="391" y="155" width="105" height="5" rx="2.5" fill="#D5DDEA"/><rect x="391" y="169" width="72" height="5" rx="2.5" fill="#D5DDEA"/>
    </g>
    <g className="robot-character" filter="url(#robot-shadow)">
      <g className="robot-arm robot-arm-left"><path d="M226 265c-24 8-39 26-50 53l-17 40 24 11 25-43 31-22" fill="#F8FBFF" stroke="#314563" strokeWidth="7" strokeLinejoin="round"/><circle cx="162" cy="359" r="14" fill="#DCEAF7" stroke="#314563" strokeWidth="6"/></g>
      <g className="robot-arm robot-arm-right"><path d="M354 264c27 8 42 25 53 51l17 39-24 12-25-43-31-21" fill="#F8FBFF" stroke="#314563" strokeWidth="7" strokeLinejoin="round"/><circle cx="426" cy="357" r="14" fill="#DCEAF7" stroke="#314563" strokeWidth="6"/></g>
      <path d="M252 226h66v38h-66z" fill="#DDE8F3" stroke="#314563" strokeWidth="6"/>
      <rect x="202" y="250" width="176" height="132" rx="42" fill="#F8FBFF" stroke="#314563" strokeWidth="7"/>
      <path d="M224 276c17-17 43-24 66-24h1v130h-47c-16 0-29-13-29-29v-49c0-11 3-20 9-28Z" fill="#fff"/>
      <path d="M286 277h63" stroke="#D8E5F3" strokeWidth="6" strokeLinecap="round"/>
      <rect x="256" y="295" width="63" height="9" rx="4.5" fill="#D9EFFF"/><rect x="256" y="313" width="46" height="8" rx="4" fill="#E5E1FF"/>
      <path d="M278 250v-17" stroke="#314563" strokeWidth="6" strokeLinecap="round"/><circle className="robot-antenna" cx="278" cy="226" r="8" fill="#39A9EA" stroke="#314563" strokeWidth="5"/>
      <g className="robot-head">
        <rect x="218" y="104" width="149" height="135" rx="47" fill="#F9FBFF" stroke="#314563" strokeWidth="7"/>
        <path d="M256 108h73c-8 14-12 27-12 40h-70c0-15 3-28 9-40Z" fill="url(#robot-accent)"/>
        <path d="M257 108h72" stroke="#fff" strokeOpacity=".62" strokeWidth="3" strokeLinecap="round"/>
        <circle className="robot-eye" cx="263" cy="174" r="8" fill="#39A9EA"/><circle className="robot-eye robot-eye-right" cx="322" cy="174" r="8" fill="#665BE8"/>
        <path d="M271 204c8 12 27 12 35 0" stroke="#314563" strokeWidth="6" strokeLinecap="round"/>
        <path d="M218 153c-15 0-22 10-22 25s7 25 22 25M367 153c15 0 22 10 22 25s-7 25-22 25" fill="#DCEAF7" stroke="#314563" strokeWidth="6"/>
        <rect x="201" y="166" width="12" height="25" rx="6" fill="#39A9EA"/><rect x="372" y="166" width="12" height="25" rx="6" fill="#665BE8"/>
      </g>
    </g>
    <g className="robot-laptop">
      <path d="M202 337h161l23 57H181l21-57Z" fill="url(#robot-laptop)" stroke="#243955" strokeWidth="5" strokeLinejoin="round"/>
      <path d="M214 347h132l13 35H201l13-35Z" fill="#F8FBFF"/>
      <path d="M226 359h55" stroke="#39A9EA" strokeWidth="5" strokeLinecap="round"/><path d="M226 371h39" stroke="#A9B8CE" strokeWidth="4" strokeLinecap="round"/><circle cx="333" cy="362" r="7" fill="#665BE8"/>
      <path d="M172 395h228l-12 13H184l-12-13Z" fill="#D7E3F0" stroke="#314563" strokeWidth="4" strokeLinejoin="round"/>
    </g>
    <g className="robot-sparkle"><path d="M455 252v18M446 261h18" stroke="#fff" strokeWidth="3" strokeLinecap="round"/><circle cx="112" cy="278" r="4" fill="#fff"/><circle cx="447" cy="320" r="3" fill="#39A9EA"/></g>
  </svg>
}
