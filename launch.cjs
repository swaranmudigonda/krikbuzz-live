const {spawn}=require('node:child_process')
const url='http://127.0.0.1:'+process.env.PORT
async function ready(){
  try{
    const r=await fetch(url+'/api/matches',{signal:AbortSignal.timeout(1300)})
    return (await r.json()).matches[0].id==='demo'
  }catch{return false}
}
async function start(){
  console.log('Krikbuzz Live',url)
  if(!await ready()){
    console.log('Starting the match. Leave this window open.')
    const child=spawn(process.execPath,['--env-file-if-exists=.env','server.js'],{stdio:'inherit'})
    child.on('exit',code=>{process.exitCode=code||0})
    for(let i=0;i<30;i++){
      await new Promise(r=>setTimeout(r,300))
      if(await ready())break
      if(child.exitCode!==null)break
    }
  }
  if(!await ready())throw Error('Server unavailable. Open Krikbuzz-Preview.html for the offline preview.')
  console.log('Ready at '+url)
  if(!process.env.NO_BROWSER)spawn('explorer.exe',[url],{stdio:'ignore'}).unref()
}
start().catch(err=>{console.error(err);process.exitCode=1})
