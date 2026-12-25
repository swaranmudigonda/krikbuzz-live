import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,scrypt,timingSafeEqual,createHash} from 'node:crypto'
import {promisify} from 'node:util'
import {WebSocketServer} from 'ws'
import {fresh,nextPick,delivery,points,buckets} from './game.js'
import {choose,commentary,answer} from './ai.js'

const db=new DatabaseSync(process.env.DB_PATH||'krik.db')
db.exec(`PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=2000;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE,name TEXT,salt TEXT,hash BLOB,role TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY,data TEXT);
CREATE TABLE IF NOT EXISTS picks(uid INTEGER,round INTEGER,innings INTEGER,ov INTEGER,bucket TEXT,points INTEGER,PRIMARY KEY(uid,round,innings,ov));
CREATE TABLE IF NOT EXISTS recaps(seq INTEGER PRIMARY KEY,data TEXT);
CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY,uid INTEGER,text TEXT,at INTEGER);
CREATE INDEX IF NOT EXISTS settle ON picks(round,innings,ov,bucket);
CREATE INDEX IF NOT EXISTS expiry ON sessions(expires);`)
setInterval(()=>db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now()),3600000).unref()
const sql=q=>db.prepare(q)
const last=JSON.parse(sql('SELECT data FROM balls ORDER BY seq DESC LIMIT 1').get()?.data||'null')
let seq=last?.seq||0,score=last?.score||fresh()
const board=()=>sql('SELECT users.id,name,sum(points) AS points FROM picks JOIN users ON users.id=uid WHERE points IS NOT NULL GROUP BY uid ORDER BY points DESC,uid LIMIT 100').all()
const history=()=>sql('SELECT chat.id,name,text,at FROM chat JOIN users ON uid=users.id ORDER BY chat.id DESC LIMIT 50').all().reverse()
const hub=new WebSocketServer({noServer:true,maxPayload:1024})
function broadcast(message){
  const json=JSON.stringify(message)
  for(const client of hub.clients){
    if(client.replaying)continue
    if(client.bufferedAmount>2e6)client.terminate()
    else if(client.readyState===1)client.send(json)
  }
}
const outcomes=[0,0,0,0,1,1,1,1,1,1,2,2,3,4,4,4,6,'W','Wd','Nb']
async function recap(b){
  const s=b.score
  const top=Object.entries(s.batters).sort((a,b)=>b[1].runs-a[1].runs)[0]
  const highlights=[s.team+' finished on '+s.runs+'/'+s.wickets+' in '+s.overs+' overs.',
    top[0]+' led with '+top[1].runs+' from '+top[1].balls+' balls.',
    s.target?(s.runs>=s.target?'Australia won.':s.runs===s.target-1?'Match tied.':'India won.'):'Australia need '+(s.runs+1)+' to win.']
  const order=await choose('Choose a lead for these three cricket highlights.',highlights,{score:'team first',player:'top batter first',result:'target or outcome first'},'score')
  if(order==='player')highlights.unshift(highlights.splice(1,1)[0])
  if(order==='result')highlights.unshift(highlights.pop())
  const data={type:'recap',seq:b.seq,highlights}
  sql('INSERT OR REPLACE INTO recaps VALUES(?,?)').run(b.seq,JSON.stringify(data))
  broadcast(data)
}
function simulate(){
  const b=delivery(score,seq+1,outcomes[Math.floor(Math.random()*outcomes.length)])
  b.next=nextPick(b.score)
  db.exec('BEGIN IMMEDIATE')
  try{
    // A second process sharing this file must never overwrite a newer ball.
    const tip=sql('SELECT seq FROM balls ORDER BY seq DESC LIMIT 1').get()?.seq||0
    if(tip!==seq){
      db.exec('ROLLBACK')
      for(const row of sql('SELECT data FROM balls WHERE seq>? ORDER BY seq').iterate(seq)){
        const missed=JSON.parse(row.data)
        score=missed.score
        seq=missed.seq
        broadcast(missed)
      }
      return {seq,score}
    }
    sql('INSERT INTO balls VALUES (?,?)').run(b.seq,JSON.stringify(b))
    if(b.complete||b.score.ended){
      for(const pick of buckets)sql('UPDATE picks SET points=? WHERE round=? AND innings=? AND ov=? AND bucket=?')
        .run(points(b.overRuns,pick),b.round,b.innings,b.over,pick)
    }
    db.exec('COMMIT')
  }catch(e){db.exec('ROLLBACK');throw e}
  seq=b.seq
  score=b.score
  broadcast(b)
  if(score.ended)recap(b).catch(console.error)
  if(b.complete||score.ended)broadcast({type:'leaderboard',leaderboard:board()})
  commentary(b).then(line=>{
    if(line===b.commentary)return
    b.commentary=line
    sql('UPDATE balls SET data=? WHERE seq=?').run(JSON.stringify(b),b.seq)
    broadcast({type:'commentary',seq:b.seq,commentary:line})
  }).catch(console.error)
  return b
}
const random=()=>randomBytes(32).toString('hex')
const digest=t=>createHash('sha256').update(t).digest('hex')
const derive=promisify(scrypt)
function check(ok,status,error){if(!ok)throw Object.assign(new Error(error),{status})}
async function auth(path,{name,email,password}){
  check(typeof email==='string'&&/^\S+@\S+\.\S+$/.test(email)&&email.length<255&&typeof password==='string'&&password.length>=8,400,'Use a valid email and at least 8 password characters.')
  email=email.toLowerCase()
  if(path.endsWith('signup')){
    check(typeof name==='string'&&name.trim()&&name.length<=35,400,'Enter a display name up to 35 characters.')
    const salt=random(),hash=await derive(password,salt,64)
    check(sql('INSERT OR IGNORE INTO users VALUES(NULL,?,?,?,?,?)').run(email,name.trim(),salt,hash,'fan').changes,409,'Email already registered.')
  }
  const row=sql('SELECT * FROM users WHERE email=?').get(email)
  check(row&&timingSafeEqual(row.hash,await derive(password,row.salt,64)),401,'Invalid credentials.')
  const {id,role}=row,token=random()
  sql('INSERT INTO sessions VALUES (?,?,?)').run(digest(token),id,Date.now()+86400000*7)
  return {token,user:{id,name:row.name,email,role}}
}
if(process.env.ADMIN_PASSWORD){
  const salt=random()
  sql("INSERT INTO users VALUES(NULL,?,'Match desk',?,?,'admin') ON CONFLICT(email) DO UPDATE SET hash=excluded.hash,salt=excluded.salt,role='admin'")
    .run(process.env.ADMIN_EMAIL||'admin@example.test',salt,await derive(process.env.ADMIN_PASSWORD,salt,64))
  db.exec("DELETE FROM sessions WHERE uid IN (SELECT id FROM users WHERE role='admin')")
}
const limits=new Map()
function limit(key,max,ms=10000){
  const now=Date.now(),times=(limits.get(key)||[]).filter(t=>now-t<ms)
  check(times.length<max,429,'Too many requests. Try again shortly.')
  limits.set(key,[...times,now])
}
setInterval(()=>{for(const [k,v] of limits)if(v.at(-1)<Date.now()-60000)limits.delete(k)},60000).unref()
const since=url=>{
  const n=Number(url.searchParams.get('since'))
  check(Number.isSafeInteger(n)&&n>=0,400,'Invalid sequence')
  return n
}
const match='/api/matches/demo/'
async function api(req,url){
  const path=url.pathname
  const user=sql('SELECT id,name,role FROM users JOIN sessions ON uid=id WHERE token=? AND expires>?')
    .get(digest(req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]||''),Date.now())
  if(req.method==='GET'){
    if(path==='/api/health')return {status:'ok'}
    if(path==='/api/matches')return {matches:[{id:'demo',name:'India vs Australia',seq,score,next:nextPick(score)}]}
    if(path===match+'state')return {seq,score,recap:JSON.parse(sql('SELECT data FROM recaps ORDER BY seq DESC LIMIT 1').get()?.data||'null'),next:nextPick(score),leaderboard:board(),chat:history(),user,
      picks:user?sql('SELECT ov AS over,innings,bucket,points FROM picks WHERE round=? AND uid=?').all(score.round,user.id):[],
      balls:sql('SELECT data FROM balls ORDER BY seq DESC LIMIT 24').all().map(r=>JSON.parse(r.data))}
    if(path===match+'leaderboard')return {leaderboard:board()}
    if(path===match+'chat')return {chat:history()}

  }
  check(req.method==='POST',404,'Route not found.')
  let raw=''
  req.setEncoding('utf8')
  for await(const part of req){raw+=part;check(raw.length<=4096,413,'Request too long.')}
  let body
  try{body=JSON.parse(raw||'{}')}catch{check(false,400,'Invalid JSON.')}
  check(body&&typeof body==='object',400,'Invalid body.')
  if(['/api/auth/signup','/api/auth/login'].includes(path)){
    limit('auth'+req.socket.remoteAddress,60)
    return auth(path,body)
  }
  if(path===match+'ask'){
    check(typeof body.question==='string'&&body.question.trim()&&body.question.length<=250,400,'Enter a short question.')
    limit('ask'+(user?.id||req.socket.remoteAddress),10)
    return {answer:await answer(body.question,score)}
  }
  check(user,401,'Sign in to participate.')
  if(path==='/api/auth/logout'){
    sql('DELETE FROM sessions WHERE token=?').run(digest(req.headers.authorization.slice(7)))
    return {ok:true}
  }
  if(path===match+'simulate'){
    check(user.role==='admin',403,'Admin only.')
    limit('admin',5)
    return simulate()
  }
  if(path===match+'predictions'){
    const {innings,over,bucket,round}=body,n=nextPick(score)
    check(buckets.includes(bucket),400,'Invalid bucket.')
    check(n&&n.innings===innings&&n.over===over&&(round===undefined||round===n.round),409,'Prediction window closed.')
    check(sql('INSERT OR IGNORE INTO picks VALUES(?,?,?,?,?,NULL)').run(user.id,n.round,innings,over,bucket).changes,409,'Already predicted.')
    return {...n,bucket}
  }
  if(path===match+'chat'){
    const {text}=body
    check(typeof text==='string'&&text.trim()&&text.length<=280,400,'Message must have 1–280 characters.')
    limit('chat'+user.id,5)
    const abusive=/fuck|shit|bitch|asshole|idiot|moron|stupid|kill yourself|bastard|chutiya|madarchod|loser|retard|dumbass|kys\b/i.test(text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,''))
    const verdict=abusive?'block':await choose('Block insults, hate, harassment, threats and abuse. Allow friendly cricket banter.',text,{allow:'safe',block:'abusive'},(process.env.GEMINI_API_KEY||process.env.AI_KEY)?'unavailable':'allow')
    check(verdict!=='unavailable',503,'Moderation unavailable. Try later.')
    check(verdict==='allow',422,'Keep the chat respectful.')
    const at=Date.now(),id=sql('INSERT INTO chat VALUES(NULL,?,?,?)').run(user.id,text,at).lastInsertRowid
    const msg={type:'chat',id,name:user.name,text,at}
    broadcast(msg)
    return msg
  }
  check(false,404,'Route not found.')
}
const files={'/':'text/html','/app.js':'text/javascript','/style.css':'text/css','/sw.js':'text/javascript','/icon.svg':'image/svg+xml','/manifest.json':'application/manifest+json'}
const server=createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
  res.setHeader('X-Frame-Options','DENY')
  try{
    const url=new URL(req.url,'http://localhost')
    if(Object.hasOwn(files,url.pathname)){
      const file=readFileSync('public'+(url.pathname==='/'?'/index.html':url.pathname))
      return res.writeHead(200,{'Content-Type':files[url.pathname]+'; charset=utf-8'}).end(file)
    }
    if(req.method==='GET'&&url.pathname===match+'balls'){
      let cursor=since(url),first=true
      const end=seq
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'})
      res.write('{"balls":[')
      while(cursor<end&&!res.destroyed){
        const rows=batch.all(cursor,end)
        if(!rows.length)break
        cursor=rows.at(-1).seq
        const ok=res.write((first?'':',')+rows.map(r=>r.data).join(','))
        first=false
        if(!ok)await new Promise(resolve=>{
          function done(){res.off('drain',done);res.off('close',done);resolve()}
          res.once('drain',done);res.once('close',done)
        })
      }
      return res.end(']}')
    }
    const data=await api(req,url)
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(data))
  }catch(e){
    if(!e.status)console.error(e)
    res.writeHead(e.status||500,{'Content-Type':'application/json'}).end(JSON.stringify({error:e.status?e.message:'Server error'}))
  }
})
const batch=sql('SELECT seq,data FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT 128')
function replay(client,cursor){
  if(client.readyState!==1)return
  client.replaying=true
  if(client.bufferedAmount>512000)return setTimeout(()=>replay(client,cursor),25)
  for(const row of batch.all(cursor,seq)){
    client.send(row.data)
    cursor=row.seq
  }
  if(cursor<seq)setImmediate(()=>replay(client,cursor))
  else {client.replaying=false;if(client.sync)client.send(JSON.stringify({type:'ready',seq}))}
}
server.on('upgrade',(req,socket,head)=>{
  try{
    const url=new URL(req.url,'http://localhost'),cursor=since(url)
    if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)return socket.destroy()
    if(url.pathname!=='/ws'||url.searchParams.get('matchId')!=='demo')return socket.destroy()
    if(cursor>seq)return socket.destroy()
    hub.handleUpgrade(req,socket,head,client=>{
      client.on('error',()=>client.terminate())
      client.on('pong',()=>client.alive=true)
      client.sync=url.searchParams.get('sync')==='1'
      replay(client,cursor)
    })
  }catch{socket.destroy()}
})
setInterval(()=>{for(const c of hub.clients){if(c.alive===false)c.terminate();else{c.alive=false;c.ping()}}},20000)
if(!seq)simulate()
setInterval(simulate,process.env.TEST_FAST==='1'?350:2600)
server.listen(Number(process.env.PORT||3000),process.env.HOST||'0.0.0.0',()=>console.log('Listening on',server.address().port))



