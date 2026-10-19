const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const WebSocket=require('ws');
const {sign}=require('../security.cjs');
const project='11111111-1111-4111-8111-111111111111',environment='dev',key='local-engine-test-only-key-20261019-0000000000';
const port=Number(process.env.FLOW_TEST_PORT||3220),root=`http://127.0.0.1:${port}`,base=`/flow/editor/${project}/dev/`;
const data=fs.mkdtempSync(path.join(os.tmpdir(),'scada-node-red-e2e-'));
let child,output='';
function claims(extra={}){return {id:project,environment,userId:'fixture-admin',role:'admin',allowCode:true,...extra};}
async function start(){
 child=spawn(process.execPath,[path.join(__dirname,'../server.cjs')],{env:{...process.env,FLOW_PROJECT_ID:project,FLOW_ENVIRONMENT:environment,FLOW_RUNTIME_KEY:key,FLOW_DATA_DIR:data,FLOW_BIND:'127.0.0.1',PORT:String(port)},stdio:['ignore','pipe','pipe']});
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
function tab(){return {id:'tab',type:'tab',label:'Real engine test'};}
function inject(wires,payload='{"valid":true}',payloadType='json'){return {id:'inject',type:'inject',z:'tab',name:'test-input',props:[{p:'payload'}],payload,payloadType,once:false,repeat:'',crontab:'',x:100,y:100,wires:[wires]};}
function debug(id,name){return {id,type:'debug',z:'tab',name,active:true,tosidebar:true,console:false,complete:'payload',targetType:'msg',x:600,y:100,wires:[]};}
function branch(){return [tab(),inject(['switch']),{id:'switch',type:'switch',z:'tab',name:'switch',property:'payload.valid',propertyType:'msg',rules:[{t:'true'},{t:'false'}],checkall:'true',outputs:2,x:300,y:100,wires:[['yes'],['no']]},debug('yes','valid-debug'),debug('no','invalid-debug')];}
async function watcher(){
 const token=sign(claims(),key),ws=new WebSocket(root.replace('http','ws')+base+'comms',{headers:{'x-scada-runtime-token':token}}),events=[];
 ws.on('message',raw=>{let value;try{value=JSON.parse(raw.toString());}catch{return;}for(const e of Array.isArray(value)?value:[value])events.push(e);});
 await once(ws,'open');ws.send(JSON.stringify({auth:token}));
 for(let i=0;i<100&&!events.some(e=>e.auth==='ok');i++)await new Promise(r=>setTimeout(r,20));
 ws.send(JSON.stringify({subscribe:'debug'}));
 return {events,ws,async wait(name){for(let i=0;i<150;i++){const match=events.find(e=>e.topic==='debug'&&e.data.name===name);if(match)return match.data;await new Promise(r=>setTimeout(r,30));}throw new Error('No real Debug message named '+name+': '+JSON.stringify(events));}};
}
test('official Node-RED runtime: graph execution, real Debug, Subflows, HTTP, credentials and restart', {timeout:120000},async t=>{
 await start();t.after(stop);
 await t.test('native Switch routes actual Inject messages and changed rules affect execution',async()=>{
  const graph=branch();const first=await deploy(graph),watch=await watcher();
  await request('inject/inject','POST',{});const valid=await watch.wait('valid-debug');assert.match(JSON.stringify(valid),/true/);
  graph.find(n=>n.id==='switch').rules=[{t:'false'},{t:'true'}];await deploy(graph);
  await request('inject/inject','POST',{});await watch.wait('invalid-debug');watch.ws.close();
  const conflict=await request('flows','POST',{rev:first.rev,flows:graph});assert.equal(conflict.status,409);
 });
 await t.test('a native reusable Subflow passes a message through an internal Change node',async()=>{
  const subflow={id:'sf',type:'subflow',name:'Reusable transformation',in:[{x:40,y:40,wires:[{id:'inside'}]}],out:[{x:400,y:40,wires:[{id:'inside',port:0}]}],env:[],meta:{},color:'#263314'};
  await deploy([tab(),subflow,inject(['instance'],'hello','str'),{id:'inside',type:'change',z:'sf',name:'transform',rules:[{t:'set',p:'payload',pt:'msg',to:'"processed:" & payload',tot:'jsonata'}],x:200,y:40,wires:[[]]},{id:'instance',type:'subflow:sf',z:'tab',x:300,y:100,wires:[['result']]},debug('result','subflow-result')]);
  const watch=await watcher();await request('inject/inject','POST',{});assert.match(JSON.stringify(await watch.wait('subflow-result')),/processed:hello/);watch.ws.close();
 });
 await t.test('HTTP In → Change → HTTP Response serves an actual POST request',async()=>{
  await deploy([tab(),{id:'httpin',type:'http in',z:'tab',url:'/echo',method:'post',upload:false,x:100,y:100,wires:[['map']]},{id:'map',type:'change',z:'tab',rules:[{t:'set',p:'payload.processed',pt:'msg',to:'true',tot:'bool'},{t:'set',p:'payload.internalAuthHeader',pt:'msg',to:'$exists(req.headers."x-scada-runtime-token")',tot:'jsonata'}],x:300,y:100,wires:[['response']]},{id:'response',type:'http response',z:'tab',statusCode:'200',headers:{},x:500,y:100,wires:[]}]);
  const result=await request('hooks/echo','POST',{value:'fixture'});assert.equal(result.status,200);assert.deepEqual(result.data,{value:'fixture',processed:true,internalAuthHeader:false});
  assert.equal((await request('hooks/echo','GET',undefined,claims({role:'viewer'}))).status,403);
 });
 await t.test('native WebSocket input/output authenticates scoped clients and rejects Viewer triggers',async()=>{
  await deploy([tab(),{id:'ws-config',type:'websocket-listener',path:'/echo-ws',wholemsg:'false'},{id:'ws-in',type:'websocket in',z:'tab',server:'ws-config',client:'',x:100,y:100,wires:[['ws-change']]},{id:'ws-change',type:'change',z:'tab',rules:[{t:'set',p:'payload',pt:'msg',to:'"echo:" & payload',tot:'jsonata'}],x:300,y:100,wires:[['ws-out']]},{id:'ws-out',type:'websocket out',z:'tab',server:'ws-config',client:'',x:500,y:100,wires:[]}]);
  const url=root.replace('http','ws')+base+'hooks/echo-ws';
  const socket=new WebSocket(url,{headers:{'x-scada-runtime-token':sign(claims(),key)}});await once(socket,'open');
  socket.send('hello');const [message]=await once(socket,'message');assert.equal(message.toString(),'echo:hello');socket.close();
  const denied=new WebSocket(url,{headers:{'x-scada-runtime-token':sign(claims({role:'viewer'}),key)}});denied.on('error',()=>{});
  const status=await new Promise(resolve=>denied.once('unexpected-response',(_req,response)=>{response.resume();resolve(response.statusCode);denied.terminate();}));assert.equal(status,401);
 });
 await t.test('runtime authentication keys are absent from native environment expressions and unsafe files are denied',async()=>{
  await deploy([tab(),inject(['env-check']),{id:'env-check',type:'change',z:'tab',rules:[{t:'set',p:'payload',pt:'msg',to:'{"runtime":$env("FLOW_RUNTIME_KEY"),"control":$env("FLOW_CONTROL_SECRET")}',tot:'jsonata'}],x:300,y:100,wires:[['env-result']]},debug('env-result','environment-result')]);
  const watch=await watcher();await request('inject/inject','POST',{});const message=await watch.wait('environment-result');const payload=JSON.parse(message.msg);assert.equal(payload.runtime,'');assert.equal(payload.control,'');assert.ok(!JSON.stringify(message).includes(key));watch.ws.close();
  const live=await request('flows');
  assert.equal((await request('flows','POST',{rev:live.data.rev,flows:[tab(),{id:'unsafe-file',type:'file',z:'tab',filename:'/data/flows.json',filenameType:'str',wires:[]}]})).status,403);
  assert.equal((await request('flows','POST',{rev:live.data.rev,flows:[tab(),{id:'unsafe-file',type:'file in',z:'tab',filename:'/proc/self/environ',filenameType:'str',wires:[[]]}]})).status,403);
 });
 await t.test('approved Function executes JavaScript with independent outputs and native error handling',async()=>{
  await deploy([tab(),inject(['code'],'{"value":42}'),{id:'code',type:'function',z:'tab',name:'approved code',func:'msg.payload.result=msg.payload.value*2; return [msg,null];',outputs:2,noerr:0,initialize:'',finalize:'',libs:[],x:300,y:100,wires:[['code-result'],['code-other']]},debug('code-result','code-result'),debug('code-other','code-other')]);
  const watch=await watcher();await request('inject/inject','POST',{});assert.match(JSON.stringify(await watch.wait('code-result')),/84/);assert.ok(!watch.events.some(e=>e.topic==='debug'&&e.data.name==='code-other'));watch.ws.close();
 });
 await t.test('credentials are masked, graph and encrypted credentials survive process restart',async()=>{
  await deploy([tab(),{id:'secret-node',type:'http request',z:'tab',name:'credential fixture',method:'GET',ret:'obj',url:'http://127.0.0.1:1',authType:'basic',credentials:{user:'fixture-user',password:'fixture-password'},x:200,y:100,wires:[[]]}]);
  const beforeCredentials=await request("credentials/http-request/secret-node");assert.equal(beforeCredentials.data.has_password,true,JSON.stringify(beforeCredentials));
  const stored=fs.readFileSync(path.join(data,'flows_cred.json'),'utf8');assert.ok(!stored.includes('fixture-password'));assert.ok(JSON.parse(stored).$);
  const exported=await request('flows');assert.ok(!JSON.stringify(exported).includes('fixture-password'));
  await stop();await start();const reloaded=await request('flows');assert.ok(reloaded.data.flows.some(n=>n.id==='secret-node'));
  const credentials=await request('credentials/http-request/secret-node');assert.equal(credentials.data.has_password,true,JSON.stringify(credentials)+" STARTUP="+output.slice(-2000));assert.equal(credentials.data.password,undefined);
 });
 await t.test('scope, roles, module installation, Function and Exec policies are enforced',async()=>{
  assert.equal((await fetch(root+base+'flows')).status,401);
  assert.equal((await request('flows','GET',undefined,claims({id:'22222222-2222-4222-8222-222222222222'}))).status,401);
  const current=await request('flows'),input={rev:current.data.rev,flows:branch()};
  assert.equal((await request('flows','POST',input,claims({role:'viewer'}))).status,403);
  assert.equal((await request('nodes','POST',{module:'unapproved-package'})).status,403);
  input.flows.push({id:'exec',type:'exec',z:'tab',command:'whoami',wires:[]});assert.equal((await request('flows','POST',input)).status,403);
  input.flows.pop();input.flows.push({id:'fn',type:'function',z:'tab',func:'return msg;',outputs:1,wires:[[]]});assert.equal((await request('flows','POST',input,claims({allowCode:false}))).status,403);
 });
 await t.test('SCADA GS1, FEFO and downtime templates execute in the real runtime',async()=>{
  for(const [name,debugName]of [['receiving','Valid result — real Debug'],['fefo','FEFO violation'],['downtime','Downtime event']]){
   const flows=JSON.parse(fs.readFileSync(path.join(__dirname,'../../edi-app/public/flow-templates/'+name+'.json'),'utf8'));
   const timer=flows.find(n=>n.type==='trigger');if(timer){timer.duration='100';timer.units='ms';}
   await deploy(flows);const watch=await watcher();await request('inject/'+flows.find(n=>n.type==='inject').id,'POST',{});await watch.wait(debugName);watch.ws.close();
  }
 });
 const metrics=await request('scada/metrics');assert.ok(metrics.data.received>0);assert.ok(metrics.data.delivered>0);
 fs.mkdirSync(path.join(__dirname,'../test-output'),{recursive:true});fs.writeFileSync(path.join(__dirname,'../test-output/runtime-evidence.json'),JSON.stringify({version:'5.0.8',metrics:metrics.data,dataDirectory:data,completedAt:new Date().toISOString()},null,2));
});

