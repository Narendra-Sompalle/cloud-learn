import Svg, { Circle, G, Path, Rect } from 'react-native-svg'

/** Decorative native vectors; no remote images or invented player data. */
export function PracticeArtwork({ kind }: { kind: 'tests' | 'challenges' }) {
  return <Svg width="100%" height={138} viewBox="0 0 340 138">
    {kind === 'tests' ? <>
      <Circle cx="170" cy="78" r="90" fill="#CBE8FC"/>
      <Circle cx="298" cy="14" r="40" fill="#DFEFFC"/>
      <G transform="rotate(-10 167 75)">
        <Rect x="122" y="13" width="98" height="119" rx="13" fill="#99CAE9"/>
        <Rect x="117" y="8" width="98" height="119" rx="13" fill="white"/>
        <Rect x="142" y="3" width="48" height="15" rx="6" fill="#278CCF"/>
        {[39, 68, 97].map(y => <G key={y}><Circle cx="137" cy={y} r="8" fill="#E0F3EB"/><Path d={`m133 ${y} 3 3 5-6`} fill="none" stroke="#258970" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/><Path d={`M154 ${y-3}h42M154 ${y+4}h28`} stroke="#CFDDEA" strokeWidth="3" strokeLinecap="round"/></G>)}
      </G>
      <Circle cx="239" cy="99" r="24" fill="#FFF" stroke="#2E95DF" strokeWidth="3"/>
      <Path d="M239 83v16l10 6" fill="none" stroke="#2E95DF" strokeWidth="3" strokeLinecap="round"/>
      <Path d="m82 39 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" fill="#2E95DF"/>
      <Circle cx="93" cy="104" r="5" fill="#FFD27C"/>
    </> : <>
      <Circle cx="40" cy="131" r="105" fill="#213D68"/>
      <Circle cx="305" cy="7" r="84" fill="#273A63"/>
      <Path d="m180 10-39 65h30l-14 50 48-70h-32l7-45Z" fill="#F8BF54"/>
      {[{ x: 81, skin: '#F7C59A', hair: '#36456C', shirt: '#2E95DF' }, { x: 260, skin: '#ECC3AB', hair: '#514D83', shirt: '#8B78DE' }].map(person => <G key={person.x}>
        <Circle cx={person.x} cy="69" r="37" fill="#DCEEFF" stroke="#71C9FC" strokeWidth="3"/>
        <Path d={`M${person.x-29} 91q29-27 58 0a35 35 0 0 1-58 0`} fill={person.shirt}/>
        <Circle cx={person.x} cy="61" r="18" fill={person.skin}/>
        <Path d={`M${person.x-19} 58q0-31 31-20l9 20q-13-2-19-12-7 13-21 12Z`} fill={person.hair}/>
        <Path d={`M${person.x-6} 67q6 6 12 0`} stroke="#6F4D4C" strokeWidth="2" fill="none" strokeLinecap="round"/>
      </G>)}
      <Path d="m25 24 3 6 7 2-7 3-3 7-3-7-7-3 7-2Zm289 72 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="#8BD5FF"/>
    </>}
  </Svg>
}
