import { sign } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'

const env = process.env
async function request(path, body) {
  const now = Math.floor(Date.now() / 1000)
  const encode = x => Buffer.from(JSON.stringify(x)).toString('base64url')
  const data = encode({alg:'ES256',kid:env.APP_STORE_CONNECT_KEY_ID,typ:'JWT'}) + '.' +
    encode({iss:env.APP_STORE_CONNECT_ISSUER_ID,iat:now-10,exp:now+240,aud:'appstoreconnect-v1'})
  const signature = sign('sha256',Buffer.from(data),{
    key:env.APP_STORE_CONNECT_PRIVATE_KEY,dsaEncoding:'ieee-p1363'
  }).toString('base64url')
  const response = await fetch('https://api.appstoreconnect.apple.com/v1/'+path, {
    ...(body && {method:'POST',body:JSON.stringify(body)}),
    headers:{...(body && {'Content-Type':'application/json'}),Authorization:'Bearer '+data+'.'+signature}, redirect:'error',signal:AbortSignal.timeout(30000)
  })
  if (!response.ok) throw Error('Apple status query returned '+response.status)
  if (body) return
  const result = await response.json()
  if (result.links?.next) throw Error('Incomplete build list')
  return result.data
}

const read = path => request(path)
const apps = await read('apps?filter[bundleId]=no.strandeconsulting.sleepy')
if (apps.length!==1) throw Error('Unexpected app identity')
const app = apps[0].id
if (!/^[1-9][0-9]{7,11}$/.test(app)) throw Error('Unexpected app identity')
console.log('App Store Connect Apple ID for no.strandeconsulting.sleepy: '+app)
const builds = n => read('builds?filter[app]='+app+'&filter[version]='+n+
  '&filter[preReleaseVersion.version]=1.1&filter[preReleaseVersion.platform]=IOS')
if (process.argv[2]==='reserve') {
  // Keep build numbers increasing across the submitted and new release trains.
  const numbers = []
  for (const version of ['1.0', '1.1']) {
    const uploads = await read('apps/'+app+'/buildUploads?filter[cfBundleShortVersionString]='+version+'&filter[platform]=IOS&limit=200')
    const existing = await read('builds?filter[app]='+app+'&filter[preReleaseVersion.version]='+version+'&filter[preReleaseVersion.platform]=IOS&limit=200')
    numbers.push(...uploads.map(row=>Number(row.attributes.cfBundleVersion)), ...existing.map(row=>Number(row.attributes.version)))
  }
  if (!numbers.every(Number.isSafeInteger)) throw Error('Unexpected iOS build numbering')
  const next = Math.max(0,...numbers)+1
  if (next<48 || (await builds(next)).length) throw Error('Cannot verify next build number')
  console.log('Production 1.1 build '+next+' available')
  appendFileSync(env.GITHUB_ENV,'SLEEPY_BUILD_NUMBER='+next+'\n')
} else {
  const n = env.SLEEPY_BUILD_NUMBER
  const assign = env.GITHUB_REF_NAME==='main' && env.ASSIGN_INTERNAL_GROUPS==='true'
  const attempted = new Set()
  for(let i=0;i<30;i++) {
    const [build] = await builds(n)
    if(build?.attributes.processingState==='VALID'){
      const {internalBuildState,externalBuildState} = (await read('builds/'+build.id+'/buildBetaDetail')).attributes
      console.log('Production '+n+' VALID, internal '+internalBuildState+', external '+externalBuildState)
      if ((assign || env.GITHUB_REF_NAME==='rc/build-60') && internalBuildState!=='MISSING_EXPORT_COMPLIANCE') {
        const groups = (await read('apps/'+app+'/betaGroups?limit=200')).filter(g => g.attributes.isInternalGroup === true)
        let assigned = 0
        for (const group of groups) {
          const path = 'betaGroups/'+group.id+'/relationships/builds'
          const members = await read(path+'?limit=200')
          if (members.some(row => row.id===build.id)) assigned++
          else if (assign && !attempted.has(group.id)) {
            attempted.add(group.id)
            try {
              await request(path, {data:[{type:'builds',id:build.id}]})
            } catch (error) {
              console.log('::warning::Internal group assignment failed. '+error.message)
            }
          }
        }
        console.log('Internal TestFlight groups assigned: '+assigned+' of '+groups.length)
        if (groups.length && (assigned < groups.length || internalBuildState!=='IN_BETA_TESTING') && i<29) {
          await wait(30000)
          continue
        }
      }
      if (internalBuildState==='MISSING_EXPORT_COMPLIANCE')
        console.log('::notice::Manual export compliance approval required in TestFlight.')
      break
    }
    if(build && build.attributes.processingState!=='PROCESSING')throw Error('Unexpected processing state')
    if(i===29) console.log('::notice::Upload accepted, Apple processing still pending.')
    else await wait(30000)
  }
}
