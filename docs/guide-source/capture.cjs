const F=require('fs'),P=require('path'),dir=P.resolve(__dirname,'..'),tmp=process.env.STAGE
process.env.SLEEPY_LAYOUT_PORT=process.env.PORT53||'5483'
for(const k of Object.keys(process.env))if(/^VITE_|SUPABASE|REVENUECAT/.test(k))delete process.env[k]
function history(){
 const sleeps=[],feeds=[],daily=[],iso=m=>new Date(m).toISOString(),now=Date.now(),b={baby_id:'baby'},mid=Date.parse('2026-12-16T00:00:00+01:00')
 for(let i=0;i<56;i++){
  const at=m=>mid-86400000*i+m*60000,v=(k,n)=>Math.round(n*Math.sin(i*3.73+k*i*.81)),w=405+v(2,16),n=w+139+v(1,10)-Math.round(i/4),a=n+67+v(4,13),z=a+154+v(5,9),c=z+79+v(7,17),e=c+142+v(3,10)
  for(const [l,h] of [[-256+v(6,17)+Math.round(i/3),w],[n,a],[z,c],[e,e+34+v(8,8)]])if(at(h)<=now)sleeps.push({...b,id:'s'+at(l),starttime:iso(at(l)),endtime:iso(at(h)),durationminutes:h-l,sleep_type:'sleep',deleted_at:null,note:null,rate:null})
  for(const m of [w+8,n-26,a+15,c+12,e+48,1140])if(at(m)<=now)feeds.push({...b,id:'f'+at(m),starttime:iso(at(m)),feedtype:'bottle',amountml:m===n-26?90:150,side:null,note:null})
  for(const m of [w+4,n-13,a+40,c+21,e+60,1160])if(at(m)<=now)daily.push({...b,id:'d'+at(m),changed_at:iso(at(m)),type:m===n-13?'both':'wet'})
 }
 for(let arr of [sleeps,feeds,daily])arr.sort((a,b)=>b.id.localeCompare(a.id))
 return {sleeps,feeds,daily}
}
let t=F.readFileSync(P.join(tmp,'tests/mobile-layout.cjs'),'utf8').split(/\r?\n/).slice(0,193)
t[52]='const records=params+"const now=Date.now(),iso=n=>new Date(n).toISOString(),{sleeps,feeds,daily}=('+history.toString().replace(/\n/g,'\\n')+')();";'
t[59]="if(url.endsWith('/diaperService.ts'))return records+\"export const diaperTypes=['wet','dirty','both','dry'],getDiaperChangesBetween=async(id,f,t)=>daily.filter(r=>r.changed_at>=f&&r.changed_at<t),getRecentDiaperChanges=async(id,n)=>daily.slice(0,n),countDiaperChangesBetween=async(...a)=>(await getDiaperChangesBetween(...a)).length,createDiaperChange=()=>{},updateDiaperChange=()=>{},deleteDiaperChange=()=>{};\";"
t.fill('',60,93)
t[131]="";let h=t.join('\n').replace("supabase={channel()", "supabase={rpc:async()=>({data:[],error:null}),channel()").replace("from(table){return", "from(table){if(table==='settling_attempts')return {select(){return this},eq(){return this},gte(){return this},order(){return {data:[]}}};return").replace("'49 kr'","'29 kr'").replace("'399 kr'","'249 kr'").replace('return p.has("empty")?0:4;','return (await getFeedsBetween(...args)).length;')
.replace('window.__waveRows??sleeps);','sleeps.filter(s=>s.starttime<to&&s.endtime>from));')
.replace(/name:p.has\('long'\).*?birth_date:'2026-08-03'/,"name:'Lumi',birth_date:'2026-06-21'")
.replace(",{...baby,id:'baby-2',name:'Alexander'}","").replaceAll('Amalie','Lumi').replaceAll('Strande Engevik – familie med et langt navn','Lumi').replaceAll("Synthetic household","Lumi")
.replace("timezoneId:'Europe/Oslo'","timezoneId:'Europe/Oslo',locale:process.env.LANG53==='no'?'nb-NO':'en-GB',deviceScaleFactor:process.env.PROBE?1:process.env.PAD?2:3,isMobile:true,hasTouch:true,serviceWorkers:'block'")
.replace("    const errors =", "    await page.clock.setFixedTime(new Date('2026-12-16T11:47:00+01:00'));const errors =")
h+="\nawait take(page,base,errors,dir); }finally{await browser?.close();server.kill()}}\nmain().catch(e=>{console.error(e);process.exitCode=1})"
async function take(page,base,errors,dir){
 const lang=process.env.LANG53||'en', pad=process.env.PAD,folder=tmp+'/renders/'+lang
 F.mkdirSync(folder,{recursive:true})
 await page.setViewportSize(pad?{width:1032,height:1376}:{width:402,height:874})
 page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,100))});page.on('response',r=>{if(r.status()>=400)console.log(r.url())})
 const screens={addsleep:'/log',diaper:'/log',home:'/',forecast:'/',daily:'/',handoff:'/log',plan:'/log/insights?section=planning',week:'/log/insights',rhythm:'/log/insights?section=rhythmTab',patterns:'/log/insights?section=patterns',log:'/log',family:'/settings/family',sound:'/settings/notifications/sound',plus:'/settings/plus',settings:'/settings',appearance:'/settings/appearance',alerts:'/settings/notifications',feed:'/?view=feed'}
 for(const [name,url] of Object.entries(screens)){
 if(process.env.ONLY&&!process.env.ONLY.split(',').includes(name))continue
 if(process.env.DAILY&&!['daily','handoff','rhythm','log'].includes(name))continue
 if(process.env.MOVIE&&!['home','forecast','daily','patterns','log'].includes(name))continue
 await page.goto(base+url+(url.includes('?')?'&':'?')+'lang='+lang+(['plus','rhythm','log','handoff'].includes(name)?'':'&plus-entitled')+'&theme=dark')
 await page.waitForTimeout(name==='home'?4200:950)
 if(['addsleep','diaper'].includes(name)){await page.getByText('+ Add',{exact:true}).click({timeout:3500});await page.getByRole('dialog').getByText(name==='diaper'?'Diaper':'Sleep',{exact:true}).click({timeout:3500});await page.waitForTimeout(600)}
 const sel={daily:'.plan-open',forecast:'.dial-center',handoff:'.log-handoff'}[name]
 if(process.env.MOVIE){
 const out=tmp+'/movie-'+lang+'/'+name;F.mkdirSync(out,{recursive:true})
 let t=Date.now(),clicked=false,idx=[]
 if(name==='patterns'||name==='log')await page.evaluate(()=>window.scrollTo(0,0))
 while(Date.now()-t<4200){
 let dt=Date.now()-t
 if(sel&&!clicked&&dt>=430){clicked=true;await page.locator(sel).click()}
 if(name==='daily'&&dt>1500)await page.locator('.sleep-planner-scroll').evaluate(e=>{if(!e.dataset.moved){e.dataset.moved='y';e.scrollBy({top:67,behavior:'smooth'})}})
 let file=out+'/'+dt+'.jpg'
 await page.screenshot({path:file,type:'jpeg',quality:96})
 idx.push(dt)
 }
 F.writeFileSync(out+'/timing.json',JSON.stringify(idx));continue
 }
 if(sel){await page.locator(sel).click({timeout:4500});await page.waitForTimeout(750)}
 if(name==='daily'){await page.locator('.sleep-planner-scroll').evaluate(e=>e.scrollBy(0,67));await page.waitForTimeout(420)}
 if(name==='family'){await page.getByText(lang==='en'?'Family members':'Familiemedlemmer',{exact:true}).first().evaluate(e=>e.scrollIntoView({block:'start'}));await page.waitForTimeout(520)}
 await page.evaluate(()=>document.fonts.ready)
 let text=await page.locator('body').innerText()
 if(name==="plus"&&(!text.includes("29 kr")||!text.includes("249 kr")||!text.includes("24 ")))throw Error("offer");F.writeFileSync(folder+"/"+name+".txt",text);if(!text||errors.length)throw Error(errors.join());console.log(name,text.replace(/\n/g,' ').slice(-355),errors.slice(-1))
 await page.screenshot({path:folder+'/'+name+'.png',animations:'disabled'})
 }
}
new Function('require','__dirname','dir','take',h)(require,P.join(tmp,'tests'),dir,take)