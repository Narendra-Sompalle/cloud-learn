import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const vite = await createServer({
  configFile: new URL('../vite.config.ts', import.meta.url).pathname,
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
})
after(() => vite.close())
const { CartoonStudioView } = await vite.ssrLoadModule(
  '/src/adventure/CartoonStudio.tsx',
)
const { defaultTraits } = await vite.ssrLoadModule(
  '/src/adventure/CartoonState.tsx',
)
const { api } = await vite.ssrLoadModule('/src/api.ts')
const noop = () => {}

test('saving a scanned selfie strips detector hints from existing studio state', async () => {
  const originalFetch = globalThis.fetch
  const scannedTraits = { ...defaultTraits, hasGlasses: true }
  let submitted
  globalThis.fetch = async (_url, options) => {
    submitted = JSON.parse(options.body)
    return new Response(JSON.stringify(submitted), { status: 200 })
  }
  try {
    await api.saveExplorerAppearance('learner', {
      mode: 'runner',
      traits: scannedTraits,
      portrait_image: 'processed-photo',
      ai_sprite: null,
      use_ai: false,
    })
    assert.deepEqual(submitted.traits, defaultTraits)
    assert.equal(submitted.portrait_image, 'processed-photo')
    assert.equal(scannedTraits.hasGlasses, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('generating a sprite from scanned or legacy traits sends the editable glasses choice', async () => {
  const originalFetch = globalThis.fetch
  let submitted
  globalThis.fetch = async (_url, options) => {
    submitted = JSON.parse(options.body)
    return new Response(JSON.stringify({ image: 'sprite' }), { status: 200 })
  }
  try {
    await api.generateCartoonSprite({
      mode: 'runner',
      traits: { ...defaultTraits, glassesStyle: 'none', hasGlasses: true },
      reference_image: null,
    })
    assert.equal(submitted.traits.glassesStyle, 'none')
    assert.equal('hasGlasses' in submitted.traits, false)
    assert.deepEqual(
      Object.keys(submitted.traits).sort(),
      Object.keys(defaultTraits).sort(),
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
function render(changes = {}) {
  const cartoon = {
    studioOpen: true,
    loading: false,
    loadFailed: false,
    canEditAppearance: true,
    loadError: '',
    saving: false,
    uploading: false,
    generating: false,
    traits: defaultTraits,
    mode: 'runner',
    premiumActive: true,
    aiEnabled: true,
    aiBlockMessage: '',
    referencePhoto: null,
    portrait: null,
    aiSprite: null,
    message: '',
    error: '',
    closeStudio: noop,
    retryLoad: noop,
    uploadPhoto: noop,
    generateSprite: noop,
    updateTrait: noop,
    setUseAi: noop,
    setMode: noop,
    reset: noop,
    saveExplorer: noop,
    ...changes,
  }
  return renderToStaticMarkup(
    React.createElement(CartoonStudioView, { cartoon }),
  )
}
function button(html, label) {
  const result = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
    .map(([markup]) => markup)
    .find((markup) =>
      markup
        .replace(/<[^>]*>/g, '')
        .trim()
        .startsWith(label),
    )
  assert.ok(result, `Missing ${label} button`)
  return result
}

test('a failed profile load leaves photo upload available and explains recovery above the editor', () => {
  const html = render({
    loadFailed: true,
    canEditAppearance: false,
    loadError: 'Try again, or upload a new photo to replace it.',
  })
  assert.doesNotMatch(button(html, 'Upload selfie'), /disabled=/)
  assert.doesNotMatch(html.match(/<fieldset\b[^>]*>/)[0], /disabled=/)
  assert.match(button(html, 'Use this explorer'), /disabled=/)
  assert.match(button(html, 'Reset explorer'), /disabled=/)
  assert.doesNotMatch(button(html, 'Try loading again'), /disabled=/)
  assert.ok(
    html.indexOf('upload a new photo') < html.indexOf('cp-studio-preview'),
  )
})

test('an explicitly uploaded replacement can be saved after an earlier load failure', () => {
  const html = render({
    loadFailed: true,
    canEditAppearance: true,
    portrait: {},
  })
  assert.doesNotMatch(button(html, 'Use this explorer'), /disabled=/)
  assert.doesNotMatch(button(html, 'Upload selfie'), /disabled=/)
  assert.doesNotMatch(html, /cp-studio-recovery/)
  assert.match(html, /Your cartoon twin/)
})

test('processing and saving still block duplicate operations and retain visible save errors', () => {
  for (const state of [
    { loading: true },
    { uploading: true },
    { saving: true },
    { generating: true },
  ]) {
    const html = render(state)
    assert.match(html, /<fieldset class="cp-studio-editor" disabled=""/)
    assert.match(
      button(html, state.saving ? 'Saving explorer' : 'Use this explorer'),
      /disabled=/,
    )
  }
  const html = render({
    loadFailed: true,
    canEditAppearance: true,
    error: 'Your explorer could not be saved. Please try again.',
  })
  assert.match(html, /role="alert">Your explorer could not be saved/)
  assert.doesNotMatch(button(html, 'Use this explorer'), /disabled=/)
})


test('photo recovery offers an explicit appearance-only generation action', () => {
  const html=render({portrait:{}, error:'Gemini returned no cartoon for this photo.'})
  assert.doesNotMatch(button(html,'Generate from appearance'), /disabled=/)
  assert.match(html,/without sending your photo/)
  assert.match(html,/Gemini returned no cartoon for this photo/)
  for(const state of [{generating:true},{saving:true},{aiEnabled:false}]) {
    assert.match(button(render({portrait:{},...state}),'Generate from appearance'),/disabled=/)
  }
  assert.doesNotMatch(render(),/> Generate from appearance</)
})

test('provider photo failures retain the actionable message in the studio', async () => {
  const fetch=globalThis.fetch
  globalThis.fetch=async()=>new Response(JSON.stringify({error:{code:'AVATAR_NO_IMAGE',message:'Gemini returned no cartoon for this photo. Choose Generate from appearance.'}}),{status:422,headers:{'Content-Type':'application/json'}})
  try {
    await assert.rejects(api.generateCartoonSprite({mode:'runner',traits:defaultTraits,reference_image:'data:image/png;base64,photo'}), /Choose Generate from appearance/)
  } finally {globalThis.fetch=fetch}
})
