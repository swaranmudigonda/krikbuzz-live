import test from 'node:test'
import assert from 'node:assert/strict'
import {answer,commentary} from './ai.js'
import {delivery,fresh} from './game.js'
test('provider choices are constrained, unknown numbers never rendered',async t=>{
  const b=delivery(fresh(),1,4)
  delete process.env.GEMINI_API_KEY
  process.env.AI_KEY='mock'
  let output='top'
  t.mock.method(globalThis,'fetch',async()=>({json:async()=>({choices:[{message:{content:output}}]})}))
  assert.equal(await answer('Leading batter?',b.score),'Gill leads with 4 runs for India.')
  output='Gill has 999 runs'
  assert.doesNotMatch(await answer('Predict the future',b.score),/999/)
  assert.equal(await commentary(b),b.commentary)
  output='b'
  assert.match(await commentary(b),/boundary/)
})
