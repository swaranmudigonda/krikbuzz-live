const teams = [
  'Gill Jaiswal Kohli Pant Rahul Pandya Jadeja Axar Kuldeep Shami Bumrah'.split(' '),
  'Head Marsh Smith Maxwell Inglis David Green Starc Cummins Zampa Hazlewood'.split(' ')
]
export const buckets = ['0-5','6-10','11+']
export function points(runs,pick){
  const actual = runs<6 ? 0 : runs<11 ? 1 : 2
  return [10,3,0][Math.abs(actual-buckets.indexOf(pick))]
}
export function fresh(round=1, innings=1, target=null){
  return {round,innings,target,team:innings===1?'India':'Australia',runs:0,wickets:0,legalBalls:0,overs:'0.0',runRate:0,
    striker:0,partner:1,batters:{},overRuns:0,recent:[],ended:false}
}
export function upcoming(s){
  if(!s.ended)return s
  return s.innings===1?fresh(s.round,2,s.runs+1):fresh(s.round+1)
}
export function nextPick(s){
  const n=upcoming(s)
  const over=Math.floor(n.legalBalls/6)+1+Number(n.recent.length>0)
  return over>20?null:{round:n.round,innings:n.innings,over}
}
export function delivery(prev,seq,event){
  const s=structuredClone(upcoming(prev))
  const over=Math.floor(s.legalBalls/6)+1
  const batter=teams[s.innings-1][s.striker]
  const legal=!['Wd','Nb'].includes(event), wicket=event==='W'
  const runs=legal?Number(event)||0:1
  s.runs+=runs
  s.overRuns+=runs
  s.recent.push(event)
  const player=s.batters[batter]??={runs:0,balls:0,out:false}
  function swap(){[s.striker,s.partner]=[s.partner,s.striker]}
  if(legal){
    s.legalBalls++
    player.balls++
    player.runs+=runs
    if(wicket){player.out=true;s.striker=++s.wickets+1}
    if(runs%2)swap()
  }
  const complete=legal && s.legalBalls%6===0
  const overRuns=s.overRuns, recent=s.recent
  if(complete){swap();s.recent=[];s.overRuns=0}
  s.overs=Math.floor(s.legalBalls/6)+'.'+s.legalBalls%6
  s.runRate=s.legalBalls?+(6*s.runs/s.legalBalls).toFixed(2):0
  s.ended=s.wickets===10||s.legalBalls===120||Boolean(s.target&&s.runs>=s.target)
  const line=({W:'Out! '+batter+' departs.',Wd:'Wide. One extra.',Nb:'No ball. One extra.',0:batter+' faces a dot.',4:'Four for '+batter+'!',6:batter+' hits six!'})[event]??batter+' adds '+runs+(runs===1?' run.':' runs.')
  return {type:'ball',seq,at:Date.now(),innings:s.innings,round:s.round,over,ball:prev.ended?1:prev.legalBalls%6+1,event,legal,wicket,batter,runs,complete,overRuns,recent,score:s,commentary:line}
}
