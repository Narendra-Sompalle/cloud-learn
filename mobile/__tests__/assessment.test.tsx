import { fireEvent, render } from '@testing-library/react-native'
import { AssessmentQuestion } from '@/components/AssessmentQuestion'
import { answerComplete, answerFields, htmlAnswerFields, nativeQuestion, readableAnswer, supportsQuestion } from '@/domain/assessment'

const single = { id: 'q', question_type: 'single_choice', prompt: 'Choose a service', options: [{ id: 'a', text: 'Compute' }, { id: 'b', text: 'Storage' }] }
it('sends the option ID from native single-choice controls', async () => {
  const onChange = jest.fn()
  const screen = await render(<AssessmentQuestion raw={single} onChange={onChange}/>)
  await fireEvent.press(screen.getByRole('radio', { name: /Storage/ }))
  expect(onChange).toHaveBeenCalledWith('b')
  expect(answerComplete(single, 'b')).toBe(true)
})
it('requires every statement and preserves server statement keys', () => {
  const raw = { id: 'q', question_type: 'yes_no_statements', prompt: 'For each statement', content: { statements: [{ id: 's1', text: 'First' }, { id: 's2', text: 'Second' }] } }
  expect(supportsQuestion(raw)).toBe(true)
  expect(answerComplete(raw, { s1: 'yes' })).toBe(false)
  expect(answerComplete(raw, { s1: 'yes', s2: 'no' })).toBe(true)
  expect(readableAnswer(raw, { s1: 'yes', s2: 'no' })).toContain('Second: No')
})
it('normalizes matching targets and workflow slots without changing IDs', () => {
  const raw = { id: 'match', question_type: 'drag_drop_workflow', prompt: 'Build a workflow', content: { modules: [{ id: 'mod-a', text: 'Read' }, { id: 'mod-b', text: 'Write' }], workflow_nodes: [{ id: 'slot-a', kind: 'answer_slot', label: 'First' }, { id: 'slot-b', kind: 'answer_slot', label: 'Second' }] } }
  const fields = answerFields(nativeQuestion(raw))
  expect(fields.map(field => field.id)).toEqual(['slot-a', 'slot-b'])
  expect(fields[0].options[0].id).toBe('mod-a')
  expect(answerComplete(raw, { 'slot-a': 'mod-b', 'slot-b': 'mod-a' })).toBe(true)
})
it('extracts authored HTML radio, checkbox, select and text responses into native fields', () => {
  const html = '<label><input type="radio" name="choice" data-option-id="a"/>Compute</label><label><input type="radio" name="choice" data-option-id="b"/>Storage</label><label><input type="checkbox" data-response-id="multi" value="x"/>First</label><select name="blank"><option value="">Choose</option><option value="sql">SQL</option></select><input name="text" type="text" aria-label="Name"/>'
  const fields = htmlAnswerFields(html)
  expect(fields.map(field => field.id)).toEqual(['choice', 'multi', 'blank', 'text'])
  expect(fields[0].options.map(option => option.text)).toEqual(['Compute', 'Storage'])
  expect(fields[1].kind).toBe('multiple')
  const raw = { id: 'html', question_html: html, question_type: 'single_choice' }
  expect(supportsQuestion(raw)).toBe(true)
  expect(answerComplete(raw, { choice: 'b', multi: ['x'], blank: 'sql', text: 'Learner' })).toBe(true)
})
it('maps authored drag targets and hotspots to the same backend response keys', () => {
  const html = '<span data-drag-item-id="item">Compute</span><div data-drop-target-id="slot">First position</div><button data-hotspot-id="region-a" aria-label="Top left">A</button>'
  const fields = htmlAnswerFields(html)
  expect(fields[0]).toMatchObject({ id: 'slot', options: [{ id: 'item', text: 'Compute' }] })
  expect(fields[1]).toMatchObject({ id: 'hotspot', options: [{ id: 'region-a', text: 'Top left' }] })
})
it('enforces the authored selection count and detects missing answer areas', () => {
  const raw = { ...single, question_type: 'multiple_select', content: { required_selections: 2 } }
  expect(answerComplete(raw, ['a'])).toBe(false)
  expect(answerComplete(raw, ['a', 'b'])).toBe(true)
  expect(supportsQuestion({ ...single, question_type: 'dropdown', options: [] })).toBe(false)
  expect(supportsQuestion({ id: 'html-only', question_html: '<p>Nothing to answer</p>' })).toBe(false)
})

it('renders dropdown answer areas as native choices with the backend blank IDs', async () => {
  const onChange = jest.fn()
  const raw = { id: 'dropdown', prompt: 'Complete the answer', question_type: 'dropdown', content: { responses: [{ id: 'blank-one', text_before: 'Choose a service', options: [{ id: 'compute', text: 'Compute' }, { id: 'storage', text: 'Storage' }] }] } }
  const screen = await render(<AssessmentQuestion raw={raw} onChange={onChange}/>)
  await fireEvent.press(screen.getByRole('radio', { name: /Storage/ }))
  expect(onChange).toHaveBeenCalledWith({ 'blank-one': 'storage' })
})

it('uses accessible multiple-choice controls that preserve IDs, show selected state and permit deselection', async () => {
  const raw = { ...single, question_type: 'multiple_select', content: { required_selections: 2 } }
  const onChange = jest.fn()
  const screen = await render(<AssessmentQuestion raw={raw} response={['a']} onChange={onChange}/>)
  expect(screen.getByRole('checkbox', { name: 'Compute' }).props.accessibilityState.checked).toBe(true)
  expect(screen.getByRole('checkbox', { name: 'Storage' }).props.accessibilityState.checked).toBe(false)
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Storage' }))
  expect(onChange).toHaveBeenLastCalledWith(['a', 'b'])
  await screen.rerender(<AssessmentQuestion raw={raw} response={['a', 'b']} onChange={onChange}/>)
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Compute' }))
  expect(onChange).toHaveBeenLastCalledWith(['b'])
})
