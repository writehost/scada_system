const test=require('node:test')
const assert=require('node:assert/strict')
const {sign,scopedKey}=require('../security.cjs')
const {execute,options}=require('../http-connector.cjs')
const project=crypto.randomUUID(),environment='dev',secret=crypto.randomUUID()
const key=scopedKey(secret,project,environment)
const token=sign({id:project,environment,role:'operator',service:true,purpose:'http'},key)
const profile={project,environment,id:'sales',method:'POST',url:'https://example.invalid/sales',auth:'bearer',token:'test-only',headers:['X-Office'],idempotent:true}
process.env.FLOW_HTTP_PROFILES=JSON.stringify([profile,{...profile,id:'other',idempotent:false}])
const request={project,environment,profile:'sales',eventId:'test:1',payload:{number:1},headers:{'X-Office':'A'}}
test('HTTP profiles are scoped and never export credentials',async()=>{
  assert.equal(options(project,'dev')[0].token,undefined)
  assert.deepEqual(options(project,'production'),[])
  const blocked=()=>assert.fail('unexpected request')
  assert.equal((await execute(request,'',secret,blocked)).status,401)
  assert.equal((await execute({...request,profile:'unknown'},token,secret,blocked)).status,403)
  assert.equal((await execute({...request,headers:{Authorization:'test'}},token,secret,blocked)).status,400)
  assert.equal((await execute({...request,profile:'other',retries:1},token,secret,blocked)).status,400)
})
test('HTTP retries keep the event key and stop at redirects',async()=>{
  const keys=[]
  const result=await execute({...request,retries:1},token,secret,async(url,opt)=>{
    keys.push(opt.headers.get('Idempotency-Key'))
    assert.equal(url,profile.url)
    assert.equal(opt.redirect,'manual')
    assert.equal(opt.headers.get('Authorization'),'Bearer test-only')
    return keys.length===1?new Response('',{status:503}):Response.json({ok:true})
  })
  assert.equal(result.data.ok,true)
  assert.equal(keys.length,2)
  assert.ok(keys[0]&&keys[0]===keys[1])
  assert.equal((await execute(request,token,secret,async()=>Response.redirect('https://example.invalid/'))).status,302)
})
test('Node routes application errors and blocks demo traffic in live mode',async t=>{
  const register=require('../nodes/node-red-contrib-scada-system/http.js')
  register.configureRuntime({project,environment,key,url:'https://gateway.invalid'})
  let handler,calls=0
  register({nodes:{registerType(_,Node){new Node({profile:'sales',live:true,retries:0,timeout:3,successField:'success',successValue:'true'})},
    createNode(n){n.status=()=>{};n.on=(event,fn)=>{if(event==='input')handler=fn}}}})
  t.mock.method(global,'fetch',async(_,opt)=>{
    calls++
    return Response.json(await execute(JSON.parse(opt.body),opt.headers['x-scada-runtime-token'],secret,async()=>Response.json({success:calls===2})))
  })
  async function run(demo){
    let out
    await handler({topic:'one',payload:{id:123},scadaDemo:demo},v=>out=v,()=>{})
    return out
  }
  assert.equal((await run(true))[0].httpResult.preview,true)
  assert.equal(calls,0)
  assert.match((await run(false))[1].httpError,/условию/)
  assert.equal((await run(false))[0].payload.success,true)
})
