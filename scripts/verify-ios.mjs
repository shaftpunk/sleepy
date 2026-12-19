import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { prod, test } from './ios-test-project.mjs'

export function verifyAssets(appId, appDir) {
  const isolated = appId === test
  const config = JSON.parse(readFileSync(join(appDir,'capacitor.config.json')))
  if (![test,prod].includes(appId) || config.appId!==appId || config.server ||
      config.appName!==(isolated?'Sleepy TEST':'Sleepy') ||
      config.webDir!==(isolated?'dist-ios-test':'dist-ios')) throw Error('Wrong native identity')
  const web = join(appDir,'public')
  const marker=join(web,'test-host.txt')
  const expected='eegkbjvnxhiovislzcbo.supabase.co'
  if (existsSync(marker)!==isolated || (isolated && readFileSync(marker,'utf8')!==expected)) throw Error('Backend marker mismatch')
  let matched=false
  for(const file of readdirSync(web,{recursive:true})) {
    if(!/\.(js|json|html|css|txt|mjs)$/.test(file)) continue
    const body=readFileSync(join(web,file),'utf8')
    if (/sb_secret_[\w-]{16,}/.test(body)) throw Error('Privileged key in bundle')
    for (const [,ref] of body.matchAll(/([a-z0-9]{20})\.supabase\.co/gi)){
      const production = createHash('sha256').update(ref).digest('hex')==='168074141fcde6e54fc3d2cb5c361870fbdb72a914ba21d8800b4545c1dd6e0c'
      if (isolated ? ref+'.supabase.co'!==expected : !production) throw Error('Cross-environment Supabase host')
      if(file.endsWith('.js') && body.includes('https://'+ref+'.supabase.co')) matched=true
    }
  }
  if(!matched) throw Error('Missing backend in bundled JavaScript')
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) verifyAssets(process.argv[2],process.argv[3])
