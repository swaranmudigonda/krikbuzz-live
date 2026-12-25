import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {delivery,fresh,nextPick,points} from './game.js'
import {answer} from './ai.js'
test('extras lock the over, do not count as balls, and settle with legal runs',()=>{
  let s=fresh(),b
  for(const [i,event] of ['Wd','Nb',4,1,0,0,2,0].entries()){
    b=delivery(s,i+1,event)
    s=b.score
    assert.equal(nextPick(s).over,2)
  }
  assert.equal(s.overs,'1.0')
  assert.equal(s.runRate,9)
  assert.equal(b.overRuns,9)
  assert.deepEqual([points(5,'0-5'),points(6,'0-5'),points(10,'6-10'),points(11,'0-5')],[10,3,10,0])
})
test('innings, target and round boundaries',()=>{
  let s=fresh()
  for(let i=1;i<=120;i++)s=delivery(s,i,0).score
  assert.equal(s.ended,true)
  s=delivery(s,121,'Wd').score
  assert.equal(s.target,1)
  assert.equal(s.ended,true)
  assert.equal(delivery(s,122,1).score.round,2)
})
test('API and 50 live fans',{timeout:30000},async t=>{
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',TEST_FAST:'1',DB_PATH:':memory:',GEMINI_API_KEY:'',AI_KEY:'',ADMIN_PASSWORD:'admin-local-only',ADMIN_EMAIL:'desk@example.test'}})
  t.after(()=>child.kill())
  child.stderr.pipe(process.stderr)
  const host='127.0.0.1:'+String((await once(child.stdout,'data'))[0]).trim().split(' ').at(-1)
  let token=''
  async function call(path,body,status=200){
    const r=await fetch('http://'+host+'/api/'+(path.startsWith('/')?'matches/demo'+path:path),{
      method:body?'POST':'GET',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)})
    const result=await r.json()
    assert.equal(r.status,status,JSON.stringify(result).slice(0,150))
    return result
  }
  assert.deepEqual(await call('health'),{status:'ok'})
  const credentials={email:'a@example.test',password:'abcdefgh',name:'Fan',role:'admin'}
  const account=await call('auth/signup',credentials)
  assert.equal(account.user.role,'fan')
  token=(await call('auth/login',credentials)).token
  await call('/simulate',{},403)
  const state=await call('/state')
  const pick={...state.next,bucket:'6-10'}
  await call('/predictions',pick)
  await call('/predictions',pick,409)
  await call('/chat',{text:'you idiot'},422)
  for(let i=0;i<4;i++)await call('/chat',{text:'nice'})
  await call('/chat',{text:'nice'},429)
  assert.match((await call('/ask',{question:'Who is the top scorer?'})).answer,/leads/)
  assert.match((await call('/ask',{question:'Will India win by 500?'})).answer,/only answer/)
  const sockets=[]
  t.after(()=>sockets.forEach(s=>s.close()))
  const cursor=(await call('/state')).seq
  function watch(from,to){
    return new Promise((resolve,reject)=>{
      const socket=new WebSocket('ws://'+host+'/ws?matchId=demo&since='+from)
      sockets.push(socket)
      socket.onerror=()=>reject(Error('socket error'))
      socket.onmessage=e=>{
        const b=JSON.parse(e.data)
        if(b.type!=='ball')return
        if(b.seq!==++from)reject(Error('gap'))
        if(b.seq===to)resolve(Date.now()-b.at)
      }
    })
  }
  const lag=Math.max(...await Promise.all(Array.from({length:50},()=>watch(cursor,cursor+4))))
  console.log('50 clients, max latency at fourth delivery',lag,'ms')
  assert.ok(lag<1000)
  sockets[0].close()
  await watch(cursor+1,cursor+5)
  const replay=await call('/balls?since='+cursor)
  assert.deepEqual(replay.balls.slice(0,5).map(b=>b.seq),[1,2,3,4,5].map(n=>cursor+n))
  while(!(await call('/leaderboard')).leaderboard.length)await new Promise(r=>setTimeout(r,250))
  await call('/predictions',pick,409)
  token=(await call('auth/login',{email:'desk@example.test',password:'admin-local-only'})).token
  await call('/simulate',{})
  await call('auth/logout',{})
  await call('/simulate',{},401)
})
