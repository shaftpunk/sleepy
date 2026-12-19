"""Generate additional routes only from reviewed content and UI translations."""
from pathlib import Path
import json,subprocess,sys,shutil,html
tools=Path(__file__).resolve().parent
dest=tools.parent/'preview/guide'
def read(name):return json.loads((tools/name).read_text(encoding='utf8'))
for code,config in read('locales.json').items():
 if not config['ready'] or code=='en':continue
 assert code.isalpha() and config['path']=='/guide/'+code+'/'
 rows=read(config['chapters'])
 assert [r[0] for r in rows]==[r[0] for r in read('en.json')]
 ui=read(config['ui'])
 assert ui.keys()==read('ui-en.json').keys() and all(ui.values())
 folder=dest/code
 assert (folder/'Sleepy-Guide-EN.pdf'.replace('EN',code.upper())).is_file()
 for row in rows:
  if len(row)>5:assert (folder/'images'/(row[5]+'.webp')).exists()
 subprocess.run([sys.executable,str(tools/'make.py'),code],check=True)
 for name in ('index.html','guide.js'):
  raw=((folder if name=='index.html' else dest)/name).read_text(encoding='utf8')
  raw=raw.replace('lang="en"','lang="'+code+'"').replace('href="/guide/"','href="'+config['path']+'"').replace('Sleepy-Guide-EN.pdf','Sleepy-Guide-'+code.upper()+'.pdf')
  if name=='index.html':raw=raw.replace('href="style.css"','href="../style.css"')
  for original in sorted(ui,key=len,reverse=True):
   val=ui[original]
   raw=raw.replace(original,html.escape(val) if name=='index.html' else val.replace("'","\\'"))
  (folder/name).write_text(raw,encoding='utf8')
