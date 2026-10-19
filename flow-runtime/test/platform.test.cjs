const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const configPath=process.env.FLOW_TEST_ACCESS_FILE;
const enabled=!!configPath;
const config=enabled?JSON.parse(fs.readFileSync(configPath)):{};
const root=process.env.FLOW_TEST_ORIGIN||'http://localhost:3216',gateway=process.env.FLOW_TEST_GATEWAY||'http://127.0.0.1:3218';
const cookies={};
async function login(role){const response=await fetch(root+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:root},body:JSON.stringify({login:'flow-'+role,password:config.adminPassword})});assert.equal(response.status,200);cookies[role]=response.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');}
async function call(url,method='GET',value,role='admin',extra={}){const response=await fetch((url.startsWith('/flow/editor/')||url.startsWith('/api/flow-runtime/')?gateway:root)+url,{method,headers:{'Content-Type':'application/json',Accept:'application/json','Node-RED-API-Version':'v2',Origin:root,Cookie:cookies[role]||'',...extra},body:value===undefined?undefined:JSON.stringify(value),redirect:'manual',signal:AbortSignal.timeout(45000)});const text=await response.text();let data;try{data=JSON.parse(text);}catch{data={text:text.slice(0,200)};}return {status:response.status,data};}
test('SCADA backend + PostgreSQL + isolated real Node-RED integration',{skip:!enabled,timeout:240000},async t=>{
 let ready=false;
 for(let attempt=0;attempt<50;attempt++){try{if((await fetch(root+'/login',{signal:AbortSignal.timeout(2000)})).ok){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,200));}
 assert.ok(ready,'The isolated SCADA backend did not become ready');
 for(const role of ['admin','editor','operator','viewer','outsider'])await login(role);
 const id=config.secondProject||config.project2,api=`/api/flow/projects/${id}`,base=`/flow/editor/${id}/dev/`;
 assert.ok(id,'Second isolated fixture project is required');
 await t.test('organization scope, authentication and role boundaries',async()=>{
  assert.equal((await call(api,'GET',undefined,'none')).status,401);
  assert.equal((await call(api,'GET',undefined,'outsider')).status,404);
  // Roles are explicitly assigned on the primary fixture project.
  const main=`/api/flow/projects/${config.project}`;
  assert.equal((await call(main+'/draft','PUT',{revision:0,flows:[]},'viewer')).status,403);
  assert.equal((await call(main+'/draft','PUT',{revision:0,flows:[]},'operator')).status,403);
  assert.equal((await call(main+'/draft','PUT',{revision:0,flows:[]},'admin',{Origin:'https://untrusted.invalid'})).status,403);
  assert.equal((await call(main+'/draft-secrets')).status,403);
  assert.equal((await call(main+'/versions','POST',{flows:[]})).status,403);
  const production=`/flow/editor/${config.project}/production/flows`;
  assert.equal((await call(production,'POST',{rev:'',flows:[],scadaRevision:0},'editor')).status,403);
 });
 let revision,firstVersion;
 const graph=[{id:'p-tab',type:'tab',label:'Platform acceptance'},
 {id:'p-inject',type:'inject',z:'p-tab',props:[{p:'payload'}],payload:'{"value":42}',payloadType:'json',x:120,y:100,wires:[['p-change']]},
 {id:'p-change',type:'change',z:'p-tab',rules:[{t:'set',p:'payload.result',pt:'msg',to:'first',tot:'str'}],x:340,y:100,wires:[['p-debug']]},
 {id:'p-debug',type:'debug',z:'p-tab',name:'platform-result',active:true,tosidebar:true,complete:'payload',x:540,y:100,wires:[]}];
 async function publish(nodes){const live=await call(base+'flows');assert.equal(live.status,200,JSON.stringify(live));const result=await call(base+'flows','POST',{rev:live.data.rev,flows:nodes,scadaRevision:revision});assert.equal(result.status,200,JSON.stringify(result));revision=result.data.draftRevision;return result.data;}
 async function trigger(){const result=await call(base+'inject/p-inject','POST',{});assert.equal(result.status,200,JSON.stringify(result));await new Promise(resolve=>setTimeout(resolve,100));const snapshot=await call(base+'scada/node/p-debug');assert.equal(snapshot.status,200);return snapshot.data.input.msg.payload;}
 await t.test('optimistic drafts, actual deployment and observed runtime output',async()=>{
  const draft=await call(api+'/draft');revision=draft.data.revision;
  const saved=await call(api+'/draft','PUT',{revision,flows:graph});assert.equal(saved.status,200,JSON.stringify(saved));
  assert.equal((await call(api+'/draft','PUT',{revision,flows:graph})).status,409);revision=saved.data.revision;
  await publish(graph);assert.deepEqual(await trigger(),{value:42,result:'first'});
  const versions=await call(api+'/versions');firstVersion=versions.data.versions[0].id;
  graph.find(n=>n.id==='p-change').rules[0].to='second';await publish(graph);assert.equal((await trigger()).result,'second');
 });
 await t.test('recorded rollback changes actual execution',async()=>{
  const live=await call(base+'flows');const result=await call(base+'scada/rollback','POST',{version:firstVersion,rev:live.data.rev,scadaRevision:revision});assert.equal(result.status,200,JSON.stringify(result));revision=result.data.draftRevision;
  assert.equal((await trigger()).result,'first');assert.ok((await call(api+'/versions')).data.versions.length>=3);
 });
 await t.test('alternate native mutation endpoints cannot bypass publication policy',async()=>{
  assert.equal((await call(base+'flow','POST',{id:'bypass',nodes:[]})).status,403);
  assert.equal((await call(base+'flow/p-tab','DELETE')).status,403);
 });
 await t.test('credentials are absent from draft, version and project responses',async()=>{
  const nodes=[...graph,{id:'p-credential',type:'http request',z:'p-tab',method:'GET',url:'http://127.0.0.1:1',authType:'basic',credentials:{user:'acceptance',password:'acceptance-secret-only'},x:200,y:240,wires:[[]]}];
  const saved=await call(api+'/draft','PUT',{revision,flows:nodes});assert.equal(saved.status,200);revision=saved.data.revision;
  for(const endpoint of [api,api+'/draft',api+'/versions'])assert.ok(!JSON.stringify((await call(endpoint)).data).includes('acceptance-secret-only'));
  await publish(nodes);assert.ok(!JSON.stringify((await call(base+'flows')).data).includes('acceptance-secret-only'));
 });
 await t.test('Subflow library publishes native graph and can be reused',async()=>{
  const flows=[{id:'p-subflow',type:'subflow',name:'Reusable acceptance',in:[{wires:[{id:'p-inner'}]}],out:[{wires:[{id:'p-inner',port:0}]}],env:[]},{id:'p-inner',type:'change',z:'p-subflow',rules:[{t:'set',p:'payload.reused',pt:'msg',to:'true',tot:'bool'}],wires:[[]]}];
  const result=await call('/api/flow/blocks','POST',{projectId:id,name:'Acceptance reusable block',flows});assert.equal(result.status,200,JSON.stringify(result));
  const blocks=(await call('/api/flow/blocks')).data.blocks;const block=blocks.find(b=>b.id===result.data.id);assert.ok(block);
  const reused=[...graph.filter(n=>n.id!=='p-change'),...block.graph,{id:'p-change',type:'subflow:p-subflow',z:'p-tab',x:340,y:100,wires:[['p-debug']]}];await publish(reused);assert.equal((await trigger()).reused,true);
  const copy=await call('/api/flow/projects','POST',{name:'Cross-project Subflow acceptance'});assert.equal(copy.status,200,JSON.stringify(copy));
  const other=copy.data.id,otherBase=`/flow/editor/${other}/dev/`;
  try{
   const live=await call(otherBase+'flows');assert.equal(live.status,200);
   const deployed=await call(otherBase+'flows','POST',{rev:live.data.rev,flows:reused,scadaRevision:0});assert.equal(deployed.status,200,JSON.stringify(deployed));
   assert.equal((await call(otherBase+'inject/p-inject','POST',{})).status,200);
   await new Promise(resolve=>setTimeout(resolve,100));
   assert.equal((await call(otherBase+'scada/node/p-debug')).data.input.msg.payload.reused,true);
  }finally{await call(`/api/flow-runtime/${other}/dev/stop`,'POST',{});await call('/api/flow/projects/'+other,'DELETE');}
 });
 await t.test('staging runtime starts separately and dev persists across actual restart',async()=>{
  const staging=`/flow/editor/${id}/staging/`;const stage=await call(staging+'flows');assert.equal(stage.status,200,JSON.stringify(stage));assert.ok(!stage.data.flows.some(n=>n.id==='p-inject'));
  assert.equal((await call(`/api/flow-runtime/${id}/dev/stop`,'POST',{})).status,200);
  assert.equal((await call(`/api/flow-runtime/${id}/dev/start`,'POST',{})).status,200);
  assert.equal((await trigger()).reused,true);
  await call(`/api/flow-runtime/${id}/staging/stop`,'POST',{});
 });
 const evidence={timestamp:new Date().toISOString(),engine:'Node-RED 5.0.8',project:id,checks:['roles','organization scope','CSRF','optimistic concurrency','deploy','actual runtime messages','rollback','secret redaction','Subflow library reuse','environment isolation','runtime restart']};
 fs.mkdirSync(path.join(__dirname,'../test-output'),{recursive:true});fs.writeFileSync(path.join(__dirname,'../test-output/platform-evidence.json'),JSON.stringify(evidence,null,2));
});
