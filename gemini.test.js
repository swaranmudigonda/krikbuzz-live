import test from 'node:test'
import assert from 'node:assert/strict'
import {choose,answer} from './ai.js'
import {fresh} from './game.js'
test('Gemini requests use the fixed provider, respect refusals and fail closed',async t=>{
  process.env.GEMINI_API_KEY='local-test'
  process.env.AI_URL='https://example.invalid'
  let called=0,host,redirect
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    called++
    host=new URL(url).hostname
    redirect=opts.redirect
    return {ok:false,status:429}
  })
  assert.match(await answer('predict tomorrow',fresh()),/only answer/)
  assert.equal(called,0)
  assert.equal(await choose('moderate','test',{allow:'safe'},'unavailable'),'unavailable')
  assert.equal(host,'generativelanguage.googleapis.com')
  assert.equal(redirect,'error')
})
