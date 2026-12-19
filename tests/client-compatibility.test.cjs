const { test } = require('node:test')
const assert = require('node:assert/strict')
test('only valid numeric minima and Apple IDs can require updates',async()=>{
 const {readPolicy,requiresUpdate,setClient,WEB_COMPATIBILITY}=await import('../src/lib/clientCompatibility.ts')
 const policy={min_ios:52,min_web:2,app_id:'1234567890'}
 for(const bad of [null,{}, {...policy,min_ios:-1},{...policy,min_web:1.2},{...policy,app_id:null},{...policy,app_id:'https://example.org'}])
  assert.equal(readPolicy(bad),null)
 assert.equal(readPolicy(policy),policy)
 assert.equal(requiresUpdate(policy,setClient('ios','52')),false)
 assert.equal(requiresUpdate(policy,setClient('ios','51')),true)
 assert.equal(requiresUpdate(policy,setClient('web',String(WEB_COMPATIBILITY))),true)
 assert.equal(requiresUpdate(policy,setClient('web','2')),false)
 assert.equal(requiresUpdate(policy,setClient('ios','52-beta')),true)
 assert.equal(requiresUpdate({min_web:0,min_ios:0,app_id:null},'unknown'),false)
})
test('version transport preserves authorization and does not modify Auth requests', async t=>{
 const {compatibilityFetch,setClient}=await import('../src/lib/clientCompatibility.ts')
 setClient('ios','53')
 t.mock.method(globalThis,'fetch',async(_url,init)=>new Response(JSON.stringify(Object.fromEntries(new Headers(init.headers)))))
 const init={headers:{authorization:'Bearer synthetic','x-client-info':'sdk'}}
 for(const path of ['/rest/v1/rpc/create_household_invitation','/functions/v1/family-message','/auth/v1/user']){
  const headers=await (await compatibilityFetch('https://example.invalid'+path,init)).json()
  assert.equal(headers.authorization,'Bearer synthetic')
  assert.equal(headers['x-client-info'],path.startsWith('/auth/')?'sdk':'sleepy-ios/53')
 }
})
