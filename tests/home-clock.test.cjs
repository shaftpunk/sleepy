const test=require('node:test'),assert=require('node:assert/strict'),ts=require('typescript'),fs=require('node:fs'),path=require('node:path')
process.env.TZ='Europe/Oslo'
const modules=new Map()
function load(file){
  if(modules.has(file))return modules.get(file)
  const out={}
  modules.set(file,out)
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText
  new Function('exports','require',code)(out,id=>load(path.resolve(path.dirname(file),id+'.ts')))
  return out
}
const {scale,buildClock,localAngle,point}=load('src/components/home-clock/sleepClockModel.ts')
const now=+new Date(2026,10,16,14),M=60000,H=60*M
const row=(start,end,id='a')=>({id,baby_id:'b',starttime:new Date(start).toISOString(),endtime:end?new Date(end).toISOString():null})
const input={now,babyId:'b',rows:[row(now-157*M,now-112*M)],next:{},current:true}
test('local hours, seconds and Cartesian positions',()=>{
  assert.deepEqual([12,15,18,9].map(h=>localAngle(now+(h-14)*H)),[-90,0,90,180])
  assert.equal(localAngle(now+30000),-29.75)
  assert.deepEqual(point(0),{x:336,y:190})
})
test('clips, excludes the outside and preserves full circles and very short arcs',()=>{
  const {arc,start,end}=scale(now)
  assert.equal(arc(start-H,end+H),arc(start,end))
  assert.equal(arc(end,end+H),null)
  assert.equal(arc(start,start),null)
  assert.ok(arc(now,now+1))
  assert.equal(arc(start,end).match(/A146/g).length,2)
  assert.equal(buildClock({...input,rows:[row(now-14*H,now-H)]}).history[0].path,arc(start,now-H))
})
test('midnight and noon keep angles continuous, endpoint label uses future side',()=>{
  for(const center of [now-2*H,now-14*H]){
    const s=scale(center)
    assert.equal(s.angle(center+H)-s.angle(center-H),60)
    assert.equal(s.ticks.length,48)
    assert.ok(s.arc(center-H,center+H))
  }
  assert.equal(scale(now).ticks.at(-1).label,'18')
})
test('Oslo spring and fall show distinct elapsed ticks and correct repeated/missing hours',()=>{
  for(const [month,date,count] of [[2,29,0],[9,25,2]]){
    const s=scale(+new Date(2026,month,date,7))
    assert.equal(s.ticks.filter(x=>x.major&&new Date(x.t).getHours()===2).length,count)
    assert.equal(new Set(s.ticks.map(x=>x.angle)).size,48)
    assert.equal(s.angle(s.end)-s.angle(s.start),360)
  }
})
test('active arc grows, no awake line during sleep',()=>{
  const sleeping=row(now-42*M,null,'active')
  const a=buildClock({...input,sleeping}),b=buildClock({...input,sleeping,now:now+M})
  assert.equal(a.awake,null)
  assert.notEqual(a.dial.arc(a.activeStart,now),b.dial.arc(b.activeStart,now+M))
})
test('switch, empty and stale histories cannot invent wake time or forecast',()=>{
  for(const change of [{babyId:'other',latest:input.rows[0]},{rows:[]},{rows:[row(now-9*H,now-7*H)]}]){
    const a=buildClock({...input,...change})
    assert.equal(a.awake,null)
    assert.equal(a.estimates.length,0)
  }
  assert.equal(buildClock({...input,babyId:'other'}).history.length,0)
})
test('dotted onset and dashed duration use separate evidence and clip at four hours',()=>{
  const next={likelyStart:now+20*M,wakeWindow:{anchorEnd:now-112*M,opensAt:now+10*M,expiresAt:now+30*M}}
  const a=buildClock({...input,next})
  assert.equal(a.estimates[0].duration,undefined)
  assert.equal(a.estimates[0].path,a.dial.arc(now+10*M,now+30*M))
  const b=buildClock({...input,next,daily:{status:'ready',predictedNaps:[{isNext:true,durationMinutes:{typicalMin:45}}]}})
  assert.equal(b.estimates[0].path,a.dial.arc(now+20*M,now+65*M))
  assert.equal(buildClock({...input,next,current:false}).estimates.length,0)
  assert.equal(buildClock({...input,next,now:now+31*M}).target,null)
})
