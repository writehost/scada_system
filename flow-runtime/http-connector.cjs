const {verify,scopedKey}=require('./security.cjs')
const {createHash}=require('node:crypto')

// The environment defines fixed operations, not a generic proxy.
function profiles(project,environment) {
  const list=JSON.parse(process.env.FLOW_HTTP_PROFILES||'[]')
  return list.filter(p=>p.project===project && p.environment===environment).map(p=>{
    const url=new URL(p.url)
    if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash ||
       !/^[\w.-]{1,64}$/.test(p.id) || !['POST','PUT','PATCH'].includes(p.method) ||
       !['basic','bearer','none'].includes(p.auth))throw Error('Invalid HTTP profile')
    const headers=p.headers||[]
    if(!Array.isArray(headers)||headers.some(h=>!/^X-[a-z0-9-]+$/i.test(h) || /^x-(forwarded|real-|original|rewrite|http-method|api-key|auth)/i.test(h)))throw Error('Invalid header')
    return {...p,headers}
  })
}
function options(project,env) {
  return profiles(project,env).map(({id,method,url,auth,headers,idempotent})=>({id,method,url,auth,headers,retry:idempotent===true}))
}
const error=(status,message)=>({status,error:message})
async function readResponse(r){
  const parts=[]
  let size=0
  for await(const chunk of r.body||[]){
    if((size+=chunk.length)>524288)throw Error('Response limit')
    parts.push(chunk)
  }
  const text=Buffer.concat(parts).toString('utf8')
  if(!text.trim())return null
  try{return JSON.parse(text)}catch{
    if(/json/i.test(r.headers.get('content-type')||''))throw Error('Invalid JSON')
    return text
  }
}
async function execute(input,token,secret,transport=fetch){
  const {project,environment,profile,headers={},retries=0,timeout=10,eventId,payload}=input
  const identity=verify(token,scopedKey(secret,project,environment),project,environment)
  if(!identity?.service || identity.purpose!=='http')return error(401,'Нет доступа к шлюзу')
  const matches=profiles(project,environment).filter(p=>p.id===profile)
  if(matches.length!==1)return error(403,'Проверьте профиль HTTP и среду')
  const p=matches[0]
  if(!Number.isInteger(timeout)||timeout<1||timeout>30||!Number.isInteger(retries)||retries<0||retries>3||
    !payload||typeof payload!=='object'||!headers||typeof headers!=='object'||Array.isArray(headers))
    return error(400,'Проверьте настройки запроса')
  const h=new Headers({'Content-Type':'application/json','Accept':'application/json'})
  for(const [name,value] of Object.entries(headers)){
    if(!p.headers.includes(name)||typeof value!=='string'||!/^[ -~]{0,512}$/.test(value))return error(400,'Недопустимый заголовок')
    h.set(name,value)
  }
  if(p.auth==='basic' && p.username && p.password)h.set('Authorization','Basic '+Buffer.from(p.username+':'+p.password).toString('base64'))
  else if(p.auth==='bearer' && p.token)h.set('Authorization','Bearer '+p.token)
  else if(p.auth!=='none')return error(503,'Проверьте авторизацию профиля')
  if(p.idempotent===true){
    if(typeof eventId!=='string'||!eventId.trim())return error(400,'Нет идентификатора события в msg.topic')
    h.set('Idempotency-Key',createHash('sha256').update(JSON.stringify([project,environment,profile,eventId])).digest('hex'))
  }else if(retries)return error(400,'Для повторов нужна защита от дублей')
  const body=JSON.stringify(payload)
  for(let attempt=1;attempt<=retries+1;attempt++){
    let response
    try{
      response=await transport(p.url,{method:p.method,headers:h,body,redirect:'manual',signal:AbortSignal.timeout(timeout*1000)})
    }catch{
      if(attempt>retries)return {...error(504,'Нет ответа. Проверьте результат у получателя.'),attempt}
    }
    if(response){
      const status=response.status
      if(attempt>retries || ![408,502,503,504].includes(status)){
        try{return {status,attempt,data:await readResponse(response)}}
        catch{return {...error(502,'Ошибка чтения ответа. Проверьте формат и лимит 512 КБ.'),attempt,upstream:status}}
      }
      await response.body?.cancel()
    }
    await new Promise(resolve=>setTimeout(resolve,500*2**(attempt-1)))
  }
}
module.exports={execute,options}
