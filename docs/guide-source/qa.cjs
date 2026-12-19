const fs=require('fs'),P=require('path'),assert=require('node:assert/strict'),{chromium}=require(process.env.PW),root=P.resolve(__dirname,'..'),site=P.join(root,'preview'),base='https://sleepy-vert-ten.vercel.app'
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.SLEEPY_CHROMIUM_PATH})
 try{
 const p=await b.newPage({viewport:{width:1360,height:940}})
 const errors=[]
 p.on('pageerror',x=>errors.push(x.message))
 await p.route('**/*',r=>{
  const u=new URL(r.request().url())
  if(u.protocol==='file:')return r.continue()
  if(u.origin!==base){errors.push(u.origin);return r.abort()}
  let f=u.pathname
  if(['/guide','/guide/'].includes(f))f='/guide/index.html'
  if(['/privacy','/terms','/support'].includes(f))f='/legal'+f+'.html'
  if(!fs.existsSync(P.join(site,f))){errors.push(f);return r.abort()}
  return r.fulfill({path:P.join(site,f)})
 })
 const url=base+'/guide/'
 await p.goto(url)
 await p.evaluate(async()=>{for(const im of document.images){im.loading='eager';await im.decode()}await document.fonts.ready})
 const ids=await p.locator('article').evaluateAll(as=>as.map(a=>a.id))
 assert.equal(ids.length,16)
 await p.screenshot({path:'tools/web.jpg'})
 await p.emulateMedia({media:'print',colorScheme:'light'})
 await p.evaluate(()=>{for(const d of document.querySelectorAll('details'))d.open=true;for(const a of document.querySelectorAll('figure a'))a.removeAttribute('href')})
 await p.pdf({path:'preview/guide/Sleepy-Guide-EN.pdf',format:'A4',preferCSSPageSize:true,displayHeaderFooter:true,printBackground:true,tagged:true,outline:true,headerTemplate:'<span></span>',footerTemplate:'<div style="font:10px Arial;color:#68455e;width:100%;padding:0 16mm;display:flex;justify-content:space-between"><span>SLEEPY  /  ENGLISH GUIDE     •     BUILD 55</span><span class="pageNumber"></span></div>'})
 if(process.argv.includes('pdf'))return
 await p.emulateMedia({media:'screen'})
 await p.goto(base+'/support#en');await p.locator('#en a[href="/guide/"]').click();await p.waitForSelector('#welcome:visible')
 const checks=await p.evaluate(()=>[...document.querySelectorAll('a')].map(a=>a.getAttribute('href')))
 for(const v of new Set(checks)){
  if(v.startsWith('#'))assert(await p.locator(v).count(),v)
  else if(!v.startsWith('mailto:'))assert(await p.evaluate(async a=>(await fetch(a)).ok,v),v)
 }
 for(const id of ids){await p.goto(url+'#'+id);await p.reload();assert(await p.locator('#'+id).isVisible(),id)}
 await p.goto(url+'#welcome')
 await p.locator('.turn:visible a').last().click()
 assert(await p.locator('#getting-started').isVisible())
 await p.locator('.turn:visible a').first().click()
 assert(await p.locator('#welcome').isVisible())
 await p.locator('#query').fill('regression');await p.locator('#results a').first().click()
 assert(await p.locator('details[open]').count())
 await p.locator('#query').fill('impossibleXYZ');assert.equal(await p.locator('#results a').count(),0)
 await p.keyboard.press('Escape');await p.locator('#query').fill('restore purchases')
 assert(await p.locator('#results a').count()>=2)
 await p.locator('#clear').click()
 await p.addScriptTag({path:P.join(process.env.STAGE,'qa/node_modules/axe-core/axe.min.js')})
 let n=0,violations={}
 for(const theme of ['light','dark']){
 if(theme==='dark')await p.locator('#theme').click()
 for(const w of [320,375,390,430]){
 await p.setViewportSize({width:w,height:844})
 for(const id of ids){
 await p.evaluate(id=>{history.pushState(null,'','#'+id);window.dispatchEvent(new PopStateEvent('popstate'))},id)
 assert(await p.locator('#'+id).isVisible(),id)
 const width=await p.evaluate(()=>document.documentElement.scrollWidth)
 if(width>w)errors.push([theme,w,id,width])
 n++
 if(w===375&&['welcome','home','faq'].includes(id))await p.screenshot({path:'tools/'+id+theme+'.jpg'})
 if(w===390){
 const vs=await p.evaluate(async()=> (await axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})).violations.map(v=>[v.id,v.nodes[0].target,v.nodes[0].failureSummary]))
 if(vs.length)violations[id+theme]=vs
 }
 }
 }
 }
 await p.locator('#menu').click();await p.locator('#contents a[href="#sleep"]').click();assert(await p.locator('#sleep').isVisible())
 console.log(n,'layouts;',checks.length,'links;',errors,'errors;',Object.keys(violations).length,'axe pages with issues',JSON.stringify(violations).slice(0,460))
 fs.writeFileSync('tools/results.json',JSON.stringify({n,errors,violations},null,2))
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})