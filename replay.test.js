import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {delivery,fresh} from './game.js'

test('restart and replay past multiple batch boundaries',{timeout:15000},async t=>{
  const dir=mkdtempSync(join(tmpdir(),'krik-'))
  const file=join(dir,'test.db')
  const db=new DatabaseSync(file)
  db.exec('CREATE TABLE balls(seq INTEGER PRIMARY KEY,data TEXT);BEGIN')
  let s=fresh()
  for(let i=1;i<=410;i++){
    const b=delivery(s,i,1)
    s=b.score
    db.prepare('INSERT INTO balls VALUES(?,?)').run(i,JSON.stringify(b))
  }
  db.exec('COMMIT')
  db.close()
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'0',TEST_FAST:'1',DB_PATH:file,GEMINI_API_KEY:'',AI_KEY:'',ADMIN_PASSWORD:''}})
  child.stderr.pipe(process.stderr)
  t.after(async()=>{
    if(child.exitCode===null){const end=once(child,'exit');child.kill();await end}
    rmSync(dir,{recursive:true,force:true})
  })
  const host='127.0.0.1:'+String((await once(child.stdout,'data'))[0]).trim().split(' ').at(-1)
  const socket=new WebSocket('ws://'+host+'/ws?matchId=demo&since=10')
  let cursor=10
  await new Promise((resolve,reject)=>{
    socket.onmessage=e=>{
      const b=JSON.parse(e.data)
      if(b.type!=='ball')return
      if(++cursor!==b.seq)reject(Error('out of order'))
      if(cursor===412)resolve()
    }
    socket.onerror=()=>reject(Error('socket failed'))
  })
  socket.close()
  const data=await (await fetch('http://'+host+'/api/matches/demo/balls?since=10')).json()
  assert.ok(data.balls.length>=402)
  data.balls.forEach((b,i)=>assert.equal(b.seq,i+11))
})
