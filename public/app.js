const $=id=>document.getElementById(id)
const dialog=document.querySelector('dialog')
const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
let state,token=localStorage.token||'',timer,sock
function notify(text){
  $('toast').textContent=text
  $('toast').hidden=false
  clearTimeout(timer)
  timer=setTimeout(()=>$('toast').hidden=true,3500)
}
async function api(path,body){
  const r=await fetch('/api/'+(path.startsWith('auth')?'':'matches/demo/')+path,{
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    method:body?'POST':'GET',body:JSON.stringify(body),signal:AbortSignal.timeout(9000)})
  const data=await r.json()
  if(r.status===401&&!path.startsWith('auth'))dialog.showModal()
  if(!r.ok)throw Error(data.error)
  return data
}
const pill=v=>'<span class="pill p'+v+'">'+v+'</span>'
function feed(){
  $('feed').innerHTML=state.balls.filter(b=>b.round===state.score.round&&b.innings===state.score.innings).map(b=>'<div class="row"><small>'+[b.over-1,b.ball].join('.')+'</small>'+pill(b.event)+'<div>'+safe(b.commentary)+'</div><small class="total">'+b.score.runs+'/'+b.score.wickets+'</small></div>').join('')||'Waiting for the first ball.'
}
function chat(){
  const box=$('messages')
  box.innerHTML=state.chat.map(m=>'<p><b>'+safe(m.name)+'</b> '+safe(m.text)+'</p>').join('')||'No messages yet. Start the conversation.'
  box.scrollTop=box.scrollHeight
}
function leaderboard(){
  $('board').innerHTML=state.leaderboard.map((u,i)=>'<div class="row">'+(i+1)+'. '+safe(u.name)+'<span>'+u.points+' pts</span></div>').join('')||'Scores appear after a predicted over ends.'
}
function prediction(){
  const n=state.next
  if(!n){$('prediction').dataset.key='';$('prediction').textContent='Predictions reopen next innings.';return}
  const pick=state.picks.find(p=>p.innings===n.innings&&p.over===n.over)
  const markup=(n.innings===1?'India':'Australia')+' · Over '+n.over+(pick?' · Locked in':' · How many runs?')+
    '<div class="options">'+['0-5','6-10','11+'].map(b=>'<button '+(pick?'disabled':'')+' class="'+(pick?.bucket===b?'chosen':'')+'">'+b+'</button>').join('')+'</div>'
  if($('prediction').dataset.key===markup)return
  $('prediction').dataset.key=markup
  $('prediction').innerHTML=markup
  for(const btn of $('prediction').querySelectorAll('button'))btn.onclick=async()=>{
    if(!state.user)return dialog.showModal()
    try{
      const p=await api('predictions',{...n,bucket:btn.textContent})
      state.picks.push(p)
      prediction()
      notify('Prediction saved for over '+n.over)
    }catch(e){notify(e.message)}
  }
}
function recap(data){
  if(!data)return
  $('recap').hidden=false
  $('recap').innerHTML='<h2>Last innings</h2>'+data.highlights.map(line=>'<p>'+safe(line)+'</p>').join('')
}
function render(){
  recap(state.recap)
  const s=state.score,b=state.balls[0]
  $('account').textContent=state.user?'Sign out · '+state.user.name:'Sign in'
  const recent=b?.recent||[]
  const left=6-recent.filter(v=>!['Wd','Nb'].includes(v)).length
  const chase=s.target?(s.ended?(s.runs>=s.target?'Australia won':s.runs===s.target-1?'Match tied':'India won'):'Need '+(s.target-s.runs)+' from '+(120-s.legalBalls)+' balls'):(s.ended?'Innings complete':'Australia yet to bat')
  $('score').innerHTML='<div class="eyebrow"><i class="flag f'+s.innings+'"></i>'+s.team+'<span>INNINGS '+s.innings+'</span></div><div class="big"><b>'+s.runs+'<i>/</i>'+s.wickets+'</b><small>'+s.overs+' <span>/ 20 ov</span></small></div><div class="metrics">CRR <strong>'+s.runRate.toFixed(2)+'</strong>'+(s.target?' Target <strong>'+s.target+'</strong>':'')+'</div><div class="chase">'+chase+'</div>'
  $('ribbon').innerHTML='<div class="strip"><label>Over '+(b?.over||1)+'</label>'+recent.map(pill).join('')+'<i class="empty"></i>'.repeat(Math.max(0,left))+'</div><div class="runs">'+(b?.overRuns||0)+(b?.overRuns===1?' run':' runs')+'</div>'
  $('card').innerHTML='<h2>'+s.team+' batting</h2><div class="row"><small>Batter</small><span>Runs (balls) · SR</span></div>'+Object.entries(s.batters).map(([name,p])=>'<div class="row">'+safe(name)+(p.out?' · out':'')+'<span>'+p.runs+' ('+p.balls+') · '+(p.balls?(p.runs*100/p.balls).toFixed(1):'–')+'</span></div>').join('')+'<div class="row">Extras<span>'+(s.runs-Object.values(s.batters).reduce((a,p)=>a+p.runs,0))+'</span></div>'
  feed()
  prediction()
  localStorage.snapshot=JSON.stringify({score:s,seq:state.seq,balls:state.balls,chat:[],picks:[],leaderboard:[],next:null})
}
async function connect(){
  try{
    if(!state){
      state=await api('state')
      render();chat();leaderboard()
    }
    const socket=new WebSocket((location.protocol==='https:'?'wss':'ws')+'://'+location.host+'/ws?matchId=demo&sync=1&since='+state.seq)
    sock=socket
    const sync=async()=>{
      $('status').textContent='● LIVE DEMO'
      try{
        const fresh=await api('state')
        if(socket!==sock)return
        if(fresh.seq<state.seq)return
        Object.assign(state,{recap:fresh.recap,chat:fresh.chat,leaderboard:fresh.leaderboard,user:fresh.user,picks:fresh.picks})
        if(fresh.seq===state.seq)state.next=fresh.next
        chat();leaderboard();render()
      }catch(e){notify(e.message)}
    }
    socket.onmessage=e=>{
      const b=JSON.parse(e.data)
      if(b.type==='ready'){sync();return}
      if(b.type==='ball'){
        if(b.seq<=state.seq)return
        if(b.seq!==state.seq+1)return socket.close()
        if(b.round!==state.score.round)state.picks=[]
        if(b.innings!==state.score.innings)state.balls=[]
        state.seq=b.seq
        state.score=b.score
        state.balls=[b,...state.balls.slice(0,23)]
        state.next=b.next
        if(b.complete||b.score.ended){
          const pick=state.picks.find(p=>p.over===b.over&&p.innings===b.innings)
          if(pick){
            const bucket=b.overRuns<6?0:b.overRuns<11?1:2
            const points=[10,3,0][Math.abs(bucket-['0-5','6-10','11+'].indexOf(pick.bucket))]
            notify('Over '+b.over+' · '+b.overRuns+' runs · +'+points+' pts')
          }
        }
        render()
      }else if(b.type==='commentary'){
        const row=state.balls.find(r=>r.seq===b.seq)
        if(row){row.commentary=b.commentary;feed()}
      }else if(b.type==='recap'){state.recap=b;recap(b)}else if(b.type==='chat'){
        if(!state.chat.some(m=>m.id===b.id))state.chat.push(b)
        state.chat=state.chat.slice(-50)
        chat()
      }else if(b.type==='leaderboard'){state.leaderboard=b.leaderboard;leaderboard()}
    }
    socket.onclose=()=>{if(socket===sock)retry()}
  }catch{
    if(!state&&localStorage.snapshot){state=JSON.parse(localStorage.snapshot);render();chat();leaderboard()}
    retry()
  }
}
function retry(){
  $('status').textContent='Offline · retrying'
  if(!state)$('score').textContent='Waiting for connection…'
  setTimeout(connect,1800)
}
for(const btn of document.querySelectorAll('nav button'))btn.onclick=()=>{
  for(const item of document.querySelectorAll('nav button')){
    item.classList.toggle('active',item===btn)
    item.setAttribute('aria-pressed',String(item===btn))
    $(item.dataset.tab).hidden=item!==btn
  }
  chat()
}
$('account').onclick=async()=>{
  if(state?.user){try{await api('auth/logout',{})}catch(e){notify(e.message);return}localStorage.removeItem('token');location.reload()}
  else dialog.showModal()
}
$('close').onclick=()=>dialog.close()
const nameInput=$('auth').elements.namedItem('name')
$('toggle').onclick=()=>{
  nameInput.hidden=!nameInput.hidden
  nameInput.required=!nameInput.hidden
  $('toggle').textContent=nameInput.hidden?'Create account':'Already registered? Sign in'
  dialog.querySelector('h2').textContent=nameInput.hidden?'Sign in':'Create account'
}
$('auth').onsubmit=async e=>{
  e.preventDefault()
  try{
    const result=await api('auth/'+(nameInput.hidden?'login':'signup'),Object.fromEntries(new FormData(e.target)))
    localStorage.token=result.token
    location.reload()
  }catch(err){dialog.querySelector('output').textContent=err.message}
}
for(const id of ['ask','send'])$(id).onsubmit=async e=>{
  e.preventDefault()
  const input=e.target.querySelector('input')
  if(id==='send'&&!state?.user)return dialog.showModal()
  const button=e.submitter
  if(button)button.disabled=true
  try{
    if(id==='ask'){
      $('answer').textContent='Checking the scorecard…'
      $('answer').textContent=(await api('ask',{question:input.value})).answer
    }else{await api('chat',{text:input.value});input.value=''}
  }catch(err){if(id==='ask')$('answer').textContent=err.message;else notify(err.message)}
  finally{if(button)button.disabled=false}
}
for(const chip of document.querySelectorAll('.chips button'))chip.onclick=()=>{
  $('ask').querySelector('input').value={'Top scorer':'Who is the top scorer?','Run rate':'What is the run rate?','Wickets':'How many wickets?'}[chip.textContent]
  $('ask').requestSubmit()
}
const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
if(Speech){
  $('voice').hidden=false
  $('voice').onclick=()=>{
    const mic=new Speech()
    mic.lang='en-IN'
    mic.onresult=e=>{$('ask').querySelector('input').value=e.results[0][0].transcript;$('ask').requestSubmit()}
    mic.onerror=()=>notify('Voice unavailable. Type your question instead.')
    mic.start()
    notify('Listening…')
  }
}
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>notify('Offline cache unavailable.'))
connect()
