const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const WebSocket=require('ws');
const {sign}=require('../security.cjs');
const project='11111111-1111-4111-8111-111111111111',environment='dev',key='local-engine-test-only-key-20261019-0000000000';
const port=Number(process.env.FLOW_TEST_PORT||3237),root=`http://127.0.0.1:${port}`,base=`/flow/editor/${project}/dev/`;
const data=fs.mkdtempSync(path.join(os.tmpdir(),'scada-node-red-e2e-'));
let child,output='';
function claims(extra={}){return {id:project,environment,userId:'fixture-admin',role:'admin',allowCode:true,...extra};}
async function start(){
 child=spawn(process.execPath,[path.join(__dirname,'../server.cjs')],{env:{...process.env,FLOW_CONNECTOR_URL:feed,FLOW_PROJECT_ID:project,FLOW_ENVIRONMENT:environment,FLOW_RUNTIME_KEY:key,FLOW_DATA_DIR:data,FLOW_BIND:'127.0.0.1',PORT:String(port)},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);
 for(let i=0;i<100;i++){if(child.exitCode!==null)throw new Error(output);try{const r=await fetch(root+'/health');if(r.ok)return;}catch{}await new Promise(r=>setTimeout(r,200));}throw new Error('Node-RED did not start: '+output);
}
async function stop(){if(child&&child.exitCode===null){child.kill('SIGTERM');await once(child,'exit');}}
async function request(url,method='GET',body,identity=claims()){
 const response=await fetch(root+base+url,{method,headers:{'Content-Type':'application/json','Node-RED-API-Version':'v2','x-scada-runtime-token':sign(identity,key)},body:body===undefined?undefined:JSON.stringify(body)});
 const text=await response.text();let result;try{result=JSON.parse(text||'{}');}catch{result={text};}return {status:response.status,data:result};
}
async function deploy(flows){const current=await request('flows');assert.equal(current.status,200,JSON.stringify(current));const result=await request('flows','POST',{rev:current.data.rev,flows});assert.equal(result.status,200,JSON.stringify(result));
 for(let i=0;i<150;i++){if((await request('scada/deployment')).data.revision===result.data.rev)return result.data;await new Promise(resolve=>setTimeout(resolve,20));}throw new Error('Native runtime did not confirm the deployed revision');}
async function watcher(){
 const token=sign(claims(),key),ws=new WebSocket(root.replace('http','ws')+base+'comms',{headers:{'x-scada-runtime-token':token}}),events=[];
 ws.on('message',raw=>{let value;try{value=JSON.parse(raw.toString());}catch{return;}for(const e of Array.isArray(value)?value:[value])events.push(e);});
 await once(ws,'open');ws.send(JSON.stringify({auth:token}));
 for(let i=0;i<100&&!events.some(e=>e.auth==='ok');i++)await new Promise(r=>setTimeout(r,20));
 ws.send(JSON.stringify({subscribe:'debug'}));
 return {events,ws,async wait(name){for(let i=0;i<150;i++){const match=events.find(e=>e.topic==='debug'&&e.data.name===name);if(match)return match.data;await new Promise(r=>setTimeout(r,30));}throw new Error('No real Debug message named '+name+': '+JSON.stringify(events));}};
}

let feed
test("Document connector requires an explicit grant and valid runtime", async()=>{
 const {documentFeed}=require("../document-feed.cjs")
 const {scopedKey}=require("../security.cjs")
 const config=JSON.stringify({project,environment,token:crypto.randomUUID(),origin:"https://example.invalid"})
 const input={project,environment,after:"0"}
 const token=sign({id:project,environment,service:true,role:"operator"},scopedKey(key,project,environment))
 assert.equal((await documentFeed(input,token,key,"")).status,403)
 assert.equal((await documentFeed(input,"invalid",key,config)).status,401)
 assert.equal((await documentFeed({...input,environment:"production"},token,key,config)).status,403)
 const original=global.fetch
 try{
  global.fetch=async (url,options)=>{
   assert.equal(url.pathname,"/api/app/flow-events")
   assert.equal(options.headers.Authorization,"Bearer "+JSON.parse(config).token)
   return Response.json({events:[]})
  }
  assert.equal((await documentFeed(input,token,key,config)).status,200)
 }finally{global.fetch=original}
})
test("WMS graph runs in native Node-RED and routes a document into preview", {timeout:60000},async t=>{
 const events=["review","final","final"].map((stage,i)=>({cursor:String(i+1),payload:{
   eventId:"1:15:"+i,event:"document.stage.changed",schemaVersion:1,siteCode:"demo",documentNo:"SALE-15",
   fromStage:"draft",stage:{id:stage},type:{id:"sale"},lines:[{oneCCode:i===1?"TEST-01":null,qty:12,uom:"шт"}]
 }}))
 const http=require("node:http").createServer((req,res)=>{
   const identity=require("../security.cjs").verify(req.headers["x-scada-runtime-token"],key,project,environment)
   if(!identity?.service){res.writeHead(401);res.end();return}
   res.end(JSON.stringify({events}))
 })
 http.listen(0,"127.0.0.1")
 await once(http,"listening")
 t.after(()=>http.close())
 feed="http://127.0.0.1:"+http.address().port
 t.after(stop)
 await start()
 const watch=await watcher()
 t.after(()=>watch.ws.close())
 await deploy(require("./document-graph.json"))
 const valid=await watch.wait("JSON или ответ 1С")
 assert.match(JSON.stringify(valid),/TEST-01/)
 const bad=await watch.wait("Проверить строки")
 assert.match(JSON.stringify(bad),/1:15:2/)
 assert.doesNotMatch(JSON.stringify(watch.events),/1:15:0/)
})
