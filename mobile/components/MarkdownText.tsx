import { Text, View } from 'react-native'
import { palette as p } from '@/theme/palette'
function Inline({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) => <Text key={i} style={part.startsWith('**') ? { fontWeight: '700' } : part.startsWith('`') ? { fontFamily: 'monospace', backgroundColor: '#EDF2F8' } : undefined}>{part.startsWith('**') ? part.slice(2, -2) : part.startsWith('`') ? part.slice(1, -1) : part}</Text>)}</>
}
export function MarkdownText({ text }: { text: string }) {
  let code = false
  return <View>{text.split('\n').map((line, index) => {
    if (line.trim().startsWith('```')) { code = !code; return null }
    const heading = /^(#{1,4})\s+/.test(line)
    return <Text key={index} selectable style={{ color: p.text, fontSize: heading ? 17 : 14, lineHeight: code ? 22 : 23, fontWeight: heading ? '700' : '400', marginTop: heading ? 12 : 2, marginBottom: !line.trim() ? 5 : 0, ...(code ? { fontFamily: 'monospace', backgroundColor: '#EDF2F8', paddingHorizontal: 8 } : {}) }}><Inline text={line.replace(/^#{1,4}\s+/, '').replace(/^\s*[-*]\s+/, '• ')}/></Text>
  })}</View>
}
