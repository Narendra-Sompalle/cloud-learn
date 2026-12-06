import { MotionPressable as Pressable, Reveal } from '@/components/Motion'
import { Modal, Text, View } from 'react-native'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { sectionStyles as s } from './SectionUI'
export function ConfirmDialog({ title, message, visible, onConfirm, onCancel, working = false, confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false }: { title: string; message: string; visible: boolean; onConfirm: () => void; onCancel: () => void; working?: boolean; confirmLabel?: string; cancelLabel?: string; danger?: boolean }) {
  const reduced = useReducedMotion()
  return <Modal visible={visible} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={() => { if (!working) onCancel() }}><View style={{ flex: 1, backgroundColor: '#151A2D88', padding: 24, justifyContent: 'center' }}><Reveal accessibilityViewIsModal when={visible} variant="scale" style={[s.card, { width: '100%', maxWidth: 460, alignSelf: 'center' }]}><Text style={s.cardTitle}>{title}</Text><Text style={s.copy}>{message}</Text><Pressable accessibilityRole="button" disabled={working} onPress={onConfirm} style={[s.button, danger && { backgroundColor: '#B13D3D' }]}><Text style={s.buttonText}>{working ? 'Please wait…' : confirmLabel}</Text></Pressable><Pressable accessibilityRole="button" disabled={working} onPress={onCancel} style={{ padding: 16, alignItems: 'center' }}><Text style={s.chipText}>{cancelLabel}</Text></Pressable></Reveal></View></Modal>
}
