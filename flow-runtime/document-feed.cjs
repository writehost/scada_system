const {verify, scopedKey} = require('./security.cjs')

// A separate opt-in from GTIN lookup. Never forward a user-supplied URL or site.
async function documentFeed(input,token,secret,config=process.env.FLOW_WMS_DOCUMENTS){
  const {project,environment,after}=input
  if(!config) return {status:403,error:'Document feed disabled'}
  const grant=JSON.parse(config)
  if(!project || project!==grant.project || environment!==grant.environment ||
     !/^[A-Za-z0-9_-]{32,128}$/.test(grant.token || '') || !/^\d{1,19}$/.test(after))
    return {status:403,error:'Document feed not granted'}
  const identity=verify(token,scopedKey(secret,project,environment),project,environment)
  if(!identity?.service) return {status:401,error:'Runtime identity required'}
  const url=new URL('/api/app/flow-events',grant.origin)
  if(url.protocol!=='https:') throw new Error('HTTPS required for WMS')
  url.search=new URLSearchParams({project,environment,after})
  const response=await fetch(url,{headers:{Authorization:'Bearer '+grant.token},redirect:'error',
    cache:'no-store',signal:AbortSignal.timeout(12000)})
  if(!response.ok) return {status:response.status,error:'WMS feed unavailable'}
  const {events}=await response.json()
  if(!Array.isArray(events)) throw new Error('Invalid event batch')
  return {status:200,events}
}
module.exports={documentFeed}
