import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import ts from 'typescript'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const source = await readFile(new URL('../src/questionBank.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText
const { isQuestionRenderable, nextBankOffset, normalizeBankQuestion, rendererKind } = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`)
const vite = await createServer({ configFile: new URL('../vite.config.ts', import.meta.url).pathname, server: { middlewareMode: true, hmr: false }, appType: 'custom' })
const { ExamPrompt, PracticeQuestionRenderer } = await vite.ssrLoadModule('/src/PracticeTest.tsx')
after(async () => vite.close())

const choiceOptions = [{ id: 'a', choice_label: 'First choice' }, { id: 'b', choice_label: 'Second choice' }]
const samples = [
  { question_type: 'single_choice', content: {}, options: choiceOptions, expected: 'single_choice', markup: 'role="radiogroup"' },
  { question_type: 'multiple_select', content: { required_selections: 2 }, options: choiceOptions, expected: 'multiple_select', markup: 'type="checkbox"' },
  { question_type: 'yes_no_statements', content: { statements: [{ id: 's1', text: 'A statement' }] }, options: [{ id: 'yes', choice_label: 'Yes' }, { id: 'no', choice_label: 'No' }], expected: 'yes_no_statements', markup: 'exam-statement-table' },
  { question_type: 'drag_drop_match', content: { items: choiceOptions, answer_areas: [{ id: 'target-1', text: 'Match this' }] }, options: [], expected: 'drag_drop_match', markup: 'exam-dragdrop-target' },
  { question_type: 'drag_drop_workflow', content: { modules: choiceOptions, workflow_nodes: [{ id: 'slot-1', kind: 'answer_slot' }], connections: [{ from: 'raw', to: 'slot-1' }] }, options: [], expected: 'drag_drop_workflow', markup: 'exam-workflow-slot' },
  { question_type: 'image_choice', content: { image: { url: '/assets/exhibit.png', alt: 'Exhibit' } }, options: choiceOptions, expected: 'image_choice', markup: 'role="radiogroup"' },
  { question_type: 'hotspot', content: { image: '/assets/exhibit.png', hotspots: [{ id: 'region-1', label: 'Select region', x: 20, y: 30 }] }, options: [], expected: 'hotspot', markup: 'exam-hotspot-regions' },
]

test('normalizes every published question type into a renderable frontend contract', () => {
  for (const [index, sample] of samples.entries()) {
    const question = normalizeBankQuestion({ id: `q-${index}`, prompt: 'Question prompt', ...sample })
    assert.equal(rendererKind(question), sample.expected)
    assert.equal(isQuestionRenderable(question), true, sample.expected)
  }
})

test('renders each published question format and never renders answer keys before submission', () => {
  for (const [index, sample] of samples.entries()) {
    const question = normalizeBankQuestion({ id: `render-${index}`, prompt: 'Rendered prompt', ...sample, correct_option_id: 'secret', explanation: 'SECRET EXPLANATION' })
    const html = renderToStaticMarkup(React.createElement(PracticeQuestionRenderer, { question, response: undefined, onChange() {} }))
    assert.ok(html.includes(sample.markup), `Expected ${sample.expected} question renderer`)
    assert.equal(html.includes('SECRET EXPLANATION'), false)
    assert.equal(html.includes('correct_option_id'), false)
  }
})

test('uses option IDs for answers and never copies answer keys into the rendered question', () => {
  const question = normalizeBankQuestion({
    id: 'q-secret', prompt: 'Choose an option', question_type: 'single_choice', options: [{ id: 'secret-id', choice_label: 'Visible choice', is_correct: true }],
    correct_option_id: 'secret-id', answer_key: { id: 'secret-id' }, explanation: 'Secret explanation', content: { correct: 'secret-id', explanation: 'Secret content' },
  })
  assert.deepEqual(question.options, [{ id: 'secret-id', text: 'Visible choice', choice_label: 'Visible choice' }])
  assert.equal(JSON.stringify(question).includes('Secret'), false)
  assert.equal(JSON.stringify(question).includes('correct'), false)
})

test('renders an imported sentence-completion dropdown between its stem and ending', () => {
  const instruction = 'To complete the sentence, select the appropriate option.'
  const question = normalizeBankQuestion({
    id: 'imported-sentence', question_type: 'dropdown', prompt: `${instruction} Hot Area:\n20019535C3F31C49C9E768B2921390F7`,
    content: { responses: [{ id: 'r1', text_before: 'An organization that hosts its infrastructure in the', text_after: ' no longer requires a data center.', options: choiceOptions }] },
  })
  assert.equal(question.prompt, instruction)
  const html = renderToStaticMarkup(React.createElement(React.Fragment, null,
    React.createElement(ExamPrompt, { prompt: question.prompt }),
    React.createElement(PracticeQuestionRenderer, { question, response: { r1: 'b' }, onChange() {} }),
  ))
  assert.match(html, /in the <span class="exam-sentence-answer"><select/)
  assert.match(html, /value="b" selected=""/)
  assert.match(html, /<\/select><\/span> no longer requires a data center\.<\/p>/)
  assert.doesNotMatch(html, /Hot Area|<h3>Answer Area<\/h3>/)
})

test('uses choice_label for display and preserves backend option position order', () => {
  const question = normalizeBankQuestion({
    id: 'q-option-order', prompt: 'Pick one', question_type: 'single_choice',
    options: [
      { id: 'second', label: 'Second', choice_label: 'Choice B', position: 2 },
      { id: 'first', label: 'First', choice_label: 'Choice A', position: 1 },
    ],
  })
  assert.deepEqual(question.options.map(option => [option.id, option.text, option.choice_label]), [['first', 'First', 'Choice A'], ['second', 'Second', 'Choice B']])
})

test('renders the real bank option fields as letter plus answer text', () => {
  const question = normalizeBankQuestion({
    id: 'bank-question', position: 0, question_type: 'single_choice', prompt: 'Question from the published bank',
    options: [{ id: 'option-id', label: 'a reduced workload for the customer service agents', choice_label: 'B', position: 1 }],
    concept: 'AI workloads', difficulty: 'medium', content: { source_content_incomplete: false },
    source: { document: 'ai-900.pdf', page: 1, question_number: 1 },
  })
  const html = renderToStaticMarkup(React.createElement(PracticeQuestionRenderer, { question, response: undefined, onChange() {} }))
  assert.match(html, />B\.<\/span>/)
  assert.match(html, /a reduced workload for the customer service agents/)
  assert.equal(question.options[0].id, 'option-id')
})

test('treats questions with missing required image or answer-area data as unavailable', () => {
  const image = normalizeBankQuestion({ id: 'q-image', prompt: 'Image question', question_type: 'image_choice', options: choiceOptions, content: {} })
  const workflow = normalizeBankQuestion({ id: 'q-flow', prompt: 'Workflow', question_type: 'drag_drop_workflow', options: [], content: { modules: choiceOptions, workflow_nodes: [] } })
  assert.equal(isQuestionRenderable(image), false)
  assert.match(image.unavailable_reason, /image/i)
  assert.equal(isQuestionRenderable(workflow), false)
  assert.match(workflow.unavailable_reason, /workflow/i)
})

test('uses backend pagination metadata to load later question-bank pages', () => {
  assert.equal(nextBankOffset({ offset: 0, limit: 100, total: 240 }, 0, 100, 100), 100)
  assert.equal(nextBankOffset({ next_offset: 200 }, 100, 100, 100), 200)
  assert.equal(nextBankOffset({ offset: 200, limit: 100, total: 240 }, 200, 100, 40), null)
  assert.equal(nextBankOffset({ has_more: false }, 0, 100, 100), null)
})
