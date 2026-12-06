// Read-only structural check. This does not grade answers or run a native device.
const fs = require('node:fs')
const ts = require('typescript')
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, file)
const { supportsQuestion } = require('../domain/assessment.ts')
const files = process.argv.slice(2)
if (!files.length) { console.error('Usage: npm run audit:bank -- page-0.json page-100.json ...'); process.exit(2) }
const kinds = {}, unsupported = []
let total = 0
for (const file of files) {
  const value = JSON.parse(fs.readFileSync(file, 'utf8'))
  const items = Array.isArray(value) ? value : value.items
  if (!Array.isArray(items)) throw new Error(`${file}: expected a question array or items array`)
  for (const question of items) {
    total++
    const kind = question.question_type || 'single_choice'
    kinds[kind] = (kinds[kind] || 0) + 1
    if (!supportsQuestion(question)) unsupported.push({ id: question.id, number: question.source_question_number, type: kind })
  }
}
console.log(JSON.stringify({ structureOnly: true, total, kinds, answerControlsAvailable: total - unsupported.length, unsupported }, null, 2))
if (unsupported.length) process.exitCode = 1
