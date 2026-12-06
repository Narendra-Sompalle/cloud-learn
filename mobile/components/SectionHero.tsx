import { StyleSheet, Text, View } from 'react-native'
import { Icon } from './Icon'
import { Reveal } from './Motion'
import { palette as p } from '@/theme/palette'
const palettes = { blue: [p.primarySoft, '#257FC2'], violet: ['#F0EDFC', '#7461BB'], green: [p.successSoft, '#28836D'], amber: ['#FFF4DE', '#AA741E'] } as const
type Props = { title: string; subtitle: string; icon: 'book' | 'code' | 'chat' | 'trophy' | 'user' | 'swords'; tone?: keyof typeof palettes }
export function SectionHero({ title, subtitle, icon, tone = 'blue' }: Props) {
  const [backgroundColor, color] = palettes[tone]
  return <Reveal style={s.wrap}><View style={s.row}><View style={[s.badge, { backgroundColor }]}><Icon name={icon} size={23} color={color}/></View><Text accessibilityRole="header" style={s.title}>{title}</Text></View><Text style={s.subtitle}>{subtitle}</Text></Reveal>
}
const s = StyleSheet.create({ wrap: { paddingTop: 22, paddingBottom: 20 }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, badge: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }, title: { flex: 1, color: p.ink, fontSize: 27, lineHeight: 34, fontWeight: '700', letterSpacing: -.7 }, subtitle: { color: p.muted, fontSize: 13, lineHeight: 21, marginTop: 10, maxWidth: 400 } })
