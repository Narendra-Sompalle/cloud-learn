import { createContext, memo, useContext, useMemo } from 'react'
import { ScrollView, View } from 'react-native'
import RenderHTML, { HTMLElementModel, HTMLContentModel, type CustomBlockRenderer } from 'react-native-render-html'
import { assetUrl } from '@/services/api'
import type { LessonMedia } from '@/domain/lesson-document'
import { LessonVideo } from './LessonVideo'

const MediaContext = createContext<{ media: LessonMedia[]; paused: boolean }>({ media: [], paused: false })
const Media: CustomBlockRenderer = ({ tnode }) => {
  const { media, paused } = useContext(MediaContext)
  const item = media.find(value => value.id === tnode.attributes['data-media-id'])
  return item ? <LessonVideo media={item} paused={paused}/> : null
}
const customHTMLElementModels = { 'lesson-video': HTMLElementModel.fromCustomModel({ tagName: 'lesson-video', contentModel: HTMLContentModel.block }) }

const Table: CustomBlockRenderer = ({ TDefaultRenderer, ...props }) => {
  const columns = (node: typeof props.tnode): number => node.tagName === 'tr' ? (node.children ?? []).length : Math.max(0, ...(node.children ?? []).map(child => columns(child as typeof props.tnode)))
  return <ScrollView horizontal showsHorizontalScrollIndicator accessibilityLabel="Scrollable lesson table"><View style={{ minWidth: columns(props.tnode) * 132 }}><TDefaultRenderer {...props}/></View></ScrollView>
}
const Pre: CustomBlockRenderer = ({ TDefaultRenderer, ...props }) => <ScrollView horizontal showsHorizontalScrollIndicator accessibilityLabel="Scrollable lesson code"><TDefaultRenderer {...props}/></ScrollView>
const renderers = { table: Table, pre: Pre, 'lesson-video': Media }
const tagsStyles = {
  body: { margin: 0, padding: 0 }, p: { marginTop: 0, marginBottom: 18 },
  h1: { fontSize: 27, lineHeight: 35, marginTop: 0, marginBottom: 20, color: '#202A3D' },
  h2: { fontSize: 22, lineHeight: 30, marginTop: 26, marginBottom: 14, color: '#202A3D' },
  h3: { fontSize: 18, lineHeight: 26, marginTop: 22, marginBottom: 12, color: '#202A3D' },
  li: { marginBottom: 9 }, pre: { backgroundColor: '#F1F5FA', padding: 14, borderRadius: 12 },
  code: { fontFamily: 'monospace', fontSize: 14 }, table: { borderWidth: 1, borderColor: '#DFE7F0', marginVertical: 16 },
  tr: { flexDirection: 'row' as const }, td: { flex: 1, minWidth: 132, padding: 10, borderWidth: .5, borderColor: '#DFE7F0' },
  th: { flex: 1, minWidth: 132, padding: 10, borderWidth: .5, borderColor: '#DFE7F0', backgroundColor: '#EDF4FB', fontWeight: '700' as const },
  blockquote: { borderLeftWidth: 3, borderColor: '#2E95DF', paddingLeft: 14, marginLeft: 0, marginRight: 0 },
}
const baseStyle = { color: '#42536A', fontSize: 16, lineHeight: 27 }
const ignoredStyles: NonNullable<React.ComponentProps<typeof RenderHTML>['ignoredStyles']> = ['width', 'minWidth', 'maxWidth', 'height', 'minHeight', 'maxHeight', 'marginLeft', 'marginRight']
export const LessonArticle = memo(function LessonArticle({ html, width, media, paused = false, onLink }: { html: string; width: number; media: LessonMedia[]; paused?: boolean; onLink: (url: string) => void }) {
  const source = useMemo(() => ({ html, baseUrl: assetUrl('/') }), [html])
  const rendererProps = useMemo(() => ({ a: { onPress: (_event: unknown, href: string) => onLink(href) } }), [onLink])
  const context = useMemo(() => ({ media, paused }), [media, paused])
  return <MediaContext.Provider value={context}><RenderHTML contentWidth={width} source={source} defaultTextProps={{ selectable: true }} ignoredStyles={ignoredStyles} ignoredDomTags={['script', 'style', 'iframe', 'head']} customHTMLElementModels={customHTMLElementModels} baseStyle={baseStyle} tagsStyles={tagsStyles} renderers={renderers} renderersProps={rendererProps}/></MediaContext.Provider>
})
