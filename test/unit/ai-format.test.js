import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRequest, detectFormat, FORMAT_OPENAI_RESPONSES } from '../../src/app/lib/ai-format.js'
import { defaultAIPresets } from '../../src/client/electerm-react/components/ai/ai-presets.js'
import defaults from '../../src/app/common/ai-config-defaults.js'

test('the default model matches the bundled preset', () => {
  const preset = defaultAIPresets.find(p => p.nameAI === defaults.nameAI)
  assert.equal(defaults.modelAI, preset.modelAI)
})

test('keeps web search alongside local tools only on the Perplexity Sonar endpoint', () => {
  const preset = defaultAIPresets.find(p => p.id === 'perplexity')
  const format = detectFormat(preset.apiPathAI)
  const request = { baseURL: preset.baseURLAI, model: preset.modelAI }
  assert.equal(format, FORMAT_OPENAI_RESPONSES)
  assert.deepEqual(buildRequest(format, request).tools, [{ type: 'web_search' }])
  const tools = [{ type: 'function', function: { name: 'lookup' } }]
  assert.deepEqual(buildRequest(format, { ...request, tools }).tools, [
    { type: 'web_search' }, { type: 'function', name: 'lookup' }
  ])
  assert.equal(buildRequest(format, { ...request, baseURL: 'https://example.org' }).tools, undefined)
  assert.equal(buildRequest(format, { ...request, model: 'other' }).tools, undefined)
})
