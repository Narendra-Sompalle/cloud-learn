import { MotionPressable as Pressable, SelectionPop } from '@/components/Motion'
import { useAppWidth } from '@/hooks/useAppWidth'
import { useMemo, useState } from 'react'
import { Image, StyleSheet, Text, TextInput, View } from 'react-native'
import RenderHTML from 'react-native-render-html'
import { assetUrl } from '@/services/api'
import { answerFields, nativeQuestion, supportsQuestion } from '@/domain/assessment'
import { rendererKind } from '@/domain/questionBank'
import type { QuestionResponse } from '@/domain/assessment-types'
import { sectionStyles as s } from './SectionUI'
import { Icon } from './Icon'
import { palette as p } from '@/theme/palette'
export function AssessmentQuestion({ raw, response, onChange, disabled = false }: { raw: unknown; response?: QuestionResponse; onChange: (response: QuestionResponse) => void; disabled?: boolean }) {
  const q = useMemo(() => nativeQuestion(raw), [raw])
  const fields = useMemo(() => answerFields(q), [q])
  const width = useAppWidth()
  const values = response && typeof response === 'object' && !Array.isArray(response) ? response : {}
  const multiple = rendererKind(q) === 'multiple_select'
  const choose = (id: string) => {
    const selected = Array.isArray(response) ? response : []
    if (!multiple) return onChange(id)
    if (!selected.includes(id) && q.content?.required_selections && selected.length >= q.content.required_selections) return
    onChange(selected.includes(id) ? selected.filter(value => value !== id) : [...selected, id])
  }
  const caseStudy = typeof q.case_study === 'string' ? q.case_study : q.case_study?.content || q.case_study?.body
  return <View>
    {caseStudy ? <Text style={s.copy}>{caseStudy}</Text> : null}
    {q.question_html ? <RenderHTML contentWidth={Math.min(width - 78, 682)} source={{ html: q.question_html, baseUrl: assetUrl('/') }} ignoredDomTags={['input', 'select', 'option', 'button', 'script', 'style', 'iframe']} baseStyle={{ color: '#1D1B2F', fontSize: 15, lineHeight: 23 }}/> : <><Text style={s.cardTitle}>{q.prompt}</Text>{q.prompt_bullets?.map((item, index) => <Text key={index} style={s.copy}>• {item}</Text>)}{q.exam_instruction ? <Text style={s.copy}>{q.exam_instruction}</Text> : null}{q.exam_note ? <Text style={s.copy}>Note: {q.exam_note}</Text> : null}{q.image_url ? <QuestionMedia url={q.image_url} hotspots={q.hotspots} selected={String(values.hotspot ?? '')} disabled={disabled} onSelect={id => onChange({ ...values, hotspot: id })}/> : null}{q.diagram_url ? <QuestionMedia url={q.diagram_url}/> : null}</>}
    {!supportsQuestion(raw) ? <Text accessibilityRole="alert" style={s.error}>This question's answer area is incomplete. Refresh the attempt or contact support.</Text> : fields.length ? fields.map(field => <View key={field.id} style={{ marginTop: 16 }}><Text style={s.copy}>{field.label}</Text>{field.kind === 'text' || field.kind === 'number' ? <TextInput accessibilityLabel={field.label} editable={!disabled} keyboardType={field.kind === 'number' ? 'numeric' : 'default'} value={String(values[field.id] ?? '')} onChangeText={value => onChange({ ...values, [field.id]: value })} maxLength={1000} style={s.input}/> : field.options.map(option => { const selected = field.kind === 'multiple' ? Array.isArray(values[field.id]) && values[field.id].includes(option.id) : values[field.id] === option.id; return <Choice key={option.id} label={option.text} selected={selected} disabled={disabled} multi={field.kind === 'multiple'} onPress={() => { const current = Array.isArray(values[field.id]) ? values[field.id] as string[] : []; onChange({ ...values, [field.id]: field.kind === 'multiple' ? selected ? current.filter(value => value !== option.id) : [...current, option.id] : option.id }) }}/> })}</View>) : <View style={{ marginTop: 15 }}>{multiple ? <Text style={s.copy}>{q.content?.required_selections ? `Select ${q.content.required_selections} answers.` : 'Select all that apply.'}</Text> : null}{q.options.map(option => <Choice key={option.id} label={option.text} selected={multiple ? Array.isArray(response) && response.includes(option.id) : response === option.id} disabled={disabled} multi={multiple} onPress={() => choose(option.id)}/>)}</View>}
  </View>
}
function Choice({ label, selected, disabled, multi, onPress }: { label: string; selected: boolean; disabled: boolean; multi: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityLabel={label} accessibilityState={{ checked: selected, disabled }} aria-checked={selected} disabled={disabled} onPress={onPress} style={({ pressed }) => [choiceStyles.row, selected && choiceStyles.selected, pressed && { opacity: .8 }]}>
    <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[choiceStyles.control, !multi && choiceStyles.radio, selected && choiceStyles.checked, selected && multi && choiceStyles.checkedBox]}>{selected ? <SelectionPop active={selected} style={{ alignItems: 'center', justifyContent: 'center' }}>{multi ? <Icon name="check" color="#FFFFFF" size={16}/> : <View style={choiceStyles.dot}/>}</SelectionPop> : null}</View>
    <Text style={choiceStyles.label}>{label}</Text>
  </Pressable>
}
const choiceStyles = StyleSheet.create({ row: { minHeight: 56, padding: 14, marginTop: 10, flexDirection: 'row', alignItems: 'flex-start', gap: 12, borderWidth: 1, borderColor: p.border, borderRadius: 14, backgroundColor: '#FFFFFF' }, selected: { borderColor: p.primary, backgroundColor: p.primarySoft }, control: { width: 22, height: 22, flexShrink: 0, marginTop: 1, borderRadius: 6, borderWidth: 2, borderColor: '#9AAEC3', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }, radio: { borderRadius: 11 }, checked: { borderColor: p.primary }, checkedBox: { backgroundColor: p.primary }, dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: p.primary }, label: { flex: 1, flexShrink: 1, minWidth: 0, color: p.ink, fontSize: 14, lineHeight: 22 } })

function QuestionMedia({ url, hotspots = [], selected, disabled = false, onSelect }: { url: string; hotspots?: { id: string; label: string; x: number; y: number; width?: number; height?: number }[]; selected?: string; disabled?: boolean; onSelect?: (id: string) => void }) {
  const [aspect, setAspect] = useState(1.5)
  return <View style={{ width: '100%', aspectRatio: aspect, marginVertical: 14 }}><Image source={{ uri: assetUrl(url) }} resizeMode="contain" accessibilityLabel="Question reference image" onLoad={event => { const image = event.nativeEvent.source; if (image.width > 0 && image.height > 0) setAspect(image.width / image.height) }} style={{ width: '100%', height: '100%' }}/>{hotspots.map((spot, index) => <Pressable feedback="none" key={spot.id} accessibilityRole="radio" accessibilityLabel={spot.label || `Region ${index + 1}`} accessibilityState={{ checked: selected === spot.id, disabled }} aria-checked={selected === spot.id} disabled={disabled} onPress={() => onSelect?.(spot.id)} style={{ position: 'absolute', left: `${spot.x}%`, top: `${spot.y}%`, width: `${spot.width ?? 8}%`, height: `${spot.height ?? 8}%`, minWidth: 25, minHeight: 25, borderWidth: 2, borderColor: '#2E95DF', backgroundColor: selected === spot.id ? '#2E95DF77' : '#FFFFFF55', alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 11, fontWeight: '800', color: '#1D1B2F' }}>{index + 1}</Text></Pressable>)}</View>
}
