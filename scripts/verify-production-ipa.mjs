import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
const config = JSON.parse(readFileSync(join(root,'capacitor.config.json')))
if (config.appId !== 'no.strandeconsulting.sleepy' || config.server?.url || config.appName !== 'Sleepy')
  throw Error('Unexpected production identity')
const web = join(root,'public')
const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_ANON_KEY
const ref = /^https:\/\/([a-z]{20})\.supabase\.co\/?$/.exec(url)?.[1]
if (!ref || createHash('sha256').update(ref).digest('hex') !== '168074141fcde6e54fc3d2cb5c361870fbdb72a914ba21d8800b4545c1dd6e0c' ||
    !key || existsSync(join(web,'test-host.txt'))) throw Error('Expected original Sleepy project')
let found = false
for(const file of readdirSync(web,{recursive:true})) {
  if(!/\.(js|json|html|txt|mjs)$/.test(file)) continue
  const body = readFileSync(join(web,file),'utf8')
  if([...body.matchAll(/([a-z0-9]{20})\.supabase\.co/gi)].some(m=>m[1]!==ref) ||
     body.includes('sleepy.review') || /sb_secret_[\w-]{16,}/.test(body))
    throw Error('Unexpected backend or review override')
  if(file.endsWith('.js') && body.includes(url) && body.includes(key)) found=true
}
if (!found) throw Error('Production backend missing from IPA')
console.log('Original production app ID, project, key and local web assets verified')
