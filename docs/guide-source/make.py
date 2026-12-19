from pathlib import Path
import json,html,re,os,shutil
root=Path(__file__).resolve().parents[1]
out=root/'preview/guide'
src=Path(os.environ['STAGE'])
base='https://sleepy-vert-ten.vercel.app'
import sys
code=sys.argv[1] if len(sys.argv)>1 else 'en'
assert code in json.loads((root/'tools/locales.json').read_text(encoding='utf8'))
if code!='en':out=out/code
chapters=json.loads((root/'tools'/(code+'.json')).read_text(encoding='utf8'))
def save(p,s):p.write_text(s,encoding='utf8')
def text(t):
 t=html.escape(t)
 t=re.sub(r'\*\*(.*?)\*\*',r'<strong>\1</strong>',t)
 return re.sub(r'\[([^\]]+)\]\(([^)]+)\)',r'<a href="\2">\1</a>',t)
def link(i,prefix=''):
 a=chapters[i]
 return f'<a href="#{a[0]}"><span>{prefix or f"{i+1:02}"}</span>{text(a[1])}</a>'
toc=''.join(link(i) for i in range(len(chapters)))
def fig(key,alt,marks=''):
 pins=''.join(f'<b aria-hidden="true" style="top:{y}%">{j+1}</b>' for j,y in enumerate(marks.split(','))) if marks else ''
 return f'<figure><a href="images/{key}.webp" target="_blank" rel="noopener"><img alt="{html.escape(alt)}" src="images/{key}.webp" width="720" height="1565" loading="lazy">{pins}</a><figcaption>Tap to enlarge · Demo data</figcaption></figure>'
def chapter(i,a):
 slug,title,path,lead,body,*rest=a
 art=fig(*rest) if rest else ''
 if slug=='clock':art=fig('home','Clock showing the solid recorded sleep arcs, gold marker and dashed prediction for Lumi.')+art
 if slug=='care':art+=fig('diaper','Change diaper form with Wet, Dirty, Both and Dry choices.')
 if slug=='insights':art=fig('rhythm','Seven rows of recorded sleep compared on a full day timeline.')+art+fig('plan','Outing planner with 12 out of 30 comparable days showing no recorded sleep for the selected hour.')
 if slug=='getting-started':art=fig('log','One day in the Log with times for a nap, feeds and diaper changes.')
 if slug=='plus':art=fig('settings','Settings with Sleepy Plus between Appearance and Account.')
 blocks='';close=''
 for line in body.splitlines():
  tag,_,v=line.partition(' ')
  if tag=='?':
   blocks+=close+'<details><summary>'+text(v)+'</summary>';close='</details>'
  elif tag.isdigit():
   if not close:blocks+='<ol>';close='</ol>'
   blocks+='<li>'+text(v)+'</li>'
  else:
   if close=='</ol>':blocks+=close;close=''
   if tag=='#':blocks+='<h3>'+text(v)+'</h3>'
   elif tag=='!':blocks+='<p class="note">'+text(v)+'</p>'
   else:blocks+='<p>'+text(line)+'</p>'
 blocks+=close
 prev=link(i-1,'← Previous') if i else ''
 nxt=link(i+1,'Next →') if i+1<len(chapters) else link(0,'Back to start')
 num=f'{i+1:02}'
 hero='<div class="intro"><small>THE SLEEPY GUIDE</small><h2 tabindex="-1">Welcome to Sleepy</h2><p>'+text(lead)+'</p><img src="images/fox.webp" width="320" height="226" alt=""></div><div class="quick"><a href="#getting-started">Your first sleep →</a><a href="#clock">Read the clock →</a><a href="#faq">Find an answer →</a></div>' if not i else f'<small>CHAPTER {num} / 16</small><h2 tabindex="-1">{text(title)}</h2><p class="lead">{text(lead)}</p>'
 return f'<article id="{slug}">{hero}<div class="path">{text(path)}</div><div class="body"><div class="copy">{blocks}</div><div class="art">{art}</div></div><nav class="turn" aria-label="Chapter navigation">{prev}{nxt}</nav></article>'
full=''.join(chapter(i,a) for i,a in enumerate(chapters))
save(out/'index.html',f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base href="/guide/"><title>Sleepy · Help center</title>
<meta name="description" content="Learn to track sleep, feeds and diapers, read Sleepy’s clock and estimates, share a family log and manage your account.">
<link rel="icon" href="images/icon.webp"><link rel="stylesheet" href="style.css"><script defer src="guide.js"></script></head>
<body><a class="skip" href="#reading">Skip to guide</a>
<header><div><a class="brand" href="#welcome"><img width="46" height="46" src="images/icon.webp" alt="">Sleepy</a><h1>Help center</h1>
<a class="pdf" href="Sleepy-Guide-EN.pdf" download>PDF ↓</a><button id="theme" aria-label="Switch to dark theme">☾</button></div></header>
<div class="layout"><aside><div class="tools"><label for="query">Search the guide</label><div class="find"><input type="search" id="query" placeholder="Try “wake window”" autocomplete="off"><button id="clear" aria-label="Clear search" hidden>×</button></div>
<button id="menu" aria-expanded="false" aria-controls="contents">All chapters <span>☰</span></button></div>
<nav id="contents" aria-label="Table of contents"><small>CONTENTS</small>{toc}</nav></aside>
<main id="reading" tabindex="-1"><section class="paper"><img src="images/icon.webp" width="88" height="88" alt=""><h2>Sleepy</h2><p>A parent’s guide to tracking sleep and everyday care</p><small>ENGLISH · BUILD 55 · 19 DECEMBER 2026</small><h3>Contents</h3><nav>{toc}</nav></section>
<div id="status" role="status"></div><div id="results"></div>{full}
<footer>Sleepy · English · Build 55 · Updated 19 December 2026<br><a href="/support#en">Support</a> · <a href="/privacy#en">Privacy</a> · <a href="/terms#en">Terms</a> · <a href="Sleepy-Guide-EN.pdf">PDF guide</a></footer></main></div></body></html>""")
if code!='en':sys.exit(0)
p=src/'public/legal/support.html'
support=p.read_text(encoding='utf8')
for lang,caption in [('en','Open the illustrated Sleepy guide'),('nb','Åpne den illustrerte brukerveiledningen på engelsk')]:
 start=support.index('<section id="'+lang+'"')
 pos=support.index('</h1>',start)+5
 support=support[:pos]+f'\n      <p><a href="/guide/" hreflang="en">{caption} →</a></p>'+support[pos:]
save(root/'preview/legal/support.html',support)
shutil.copy(src/'public/favicon.svg',root/'preview/favicon.svg')
config=json.loads((src/'vercel.json').read_text())
config['rewrites'].insert(0,{'source':'/guide','destination':'/guide/index.html'})
save(root/'vercel.json',json.dumps(config,indent=2))
