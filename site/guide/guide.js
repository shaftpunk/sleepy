document.documentElement.classList.add('js')
const $=s=>document.querySelector(s),articles=[...document.querySelectorAll('article')],links=[...document.querySelectorAll('#contents a')]
const input=$('#query'),results=$('#results'),statusLine=$('#status'),clear=$('#clear'),menu=$('#menu')
function theme(dark){
 document.documentElement.classList.toggle('dark',dark)
 $('#theme').textContent=dark?'☀':'☾'
 $('#theme').setAttribute('aria-label',dark?'Switch to light theme':'Switch to dark theme')
}
theme(matchMedia('(prefers-color-scheme:dark)').matches)
$('#theme').onclick=()=>theme(!document.documentElement.classList.contains('dark'))
function expand(open){menu.setAttribute('aria-expanded',String(open));$('aside').classList.toggle('open',open)}
menu.onclick=()=>expand(menu.getAttribute('aria-expanded')!=='true')
let current
function go(focus){
 expand(false);input.value='';clear.hidden=true;results.replaceChildren();statusLine.textContent=''
 current=articles.find(a=>a.id===location.hash.slice(1))||articles[0]
 articles.forEach(a=>a.hidden=a!==current)
 links.forEach(a=>{if(a.hash==='#'+current.id)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')})
 document.title=current.querySelector('h2').textContent+' · Sleepy help'
 if(focus)current.querySelector('h2').focus({preventScroll:true})
 window.scrollTo(0,0)
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a[href^="#"]')
 if(!a||e.metaKey||e.ctrlKey||e.shiftKey||!articles.some(el=>el.id===a.hash.slice(1)))return
 e.preventDefault()
 if(location.hash!==a.hash)history.pushState(null,'',a.hash)
 go(true)
 if(a.dataset.q)current.querySelectorAll('details')[Number(a.dataset.q)-1].open=true
})
window.addEventListener('popstate',()=>go(true))
const norm=s=>s.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,' ').trim()
const index=articles.map(a=>({a,title:a.querySelector('h2').textContent,parts:[...a.querySelectorAll('.copy p,.copy li,.copy h3,.copy summary')]}))
input.oninput=()=>{
 let words=norm(input.value).split(' ').filter(Boolean)
 if(!words.length){go(false);input.focus();return}
 expand(false);clear.hidden=false;results.replaceChildren()
 for(let {a,title,parts} of index){
  a.hidden=true
  const all=norm(title+' '+parts.map(p=>p.textContent).join(' '))
  if(!words.every(w=>all.includes(w)))continue
  let match=parts.find(p=>words.every(w=>norm(p.textContent).includes(w)))||parts.find(p=>words.some(w=>norm(p.textContent).includes(w)))
  const link=document.createElement('a'),b=document.createElement('strong'),p=document.createElement('p')
  link.href='#'+a.id;b.textContent=title;p.textContent=match?.textContent||a.querySelector('.lead,.intro p').textContent
  if(match?.closest('details'))link.dataset.q=[...a.querySelectorAll('details')].indexOf(match.closest('details'))+1
  link.append(b,p);results.append(link)
 }
 const n=results.childElementCount
 statusLine.textContent=n?n+' matching chapter'+(n===1?'':'s'):'No matches. Try “nap”, “feed” or “restore”.'
}
clear.onclick=()=>{go(false);input.focus()}
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(menu.getAttribute('aria-expanded')==='true'){expand(false);menu.focus()}else clear.click()}})
go(false)
