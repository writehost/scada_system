const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {once}=require('node:events'),WebSocket=require('ws');
const enabled=!!process.env.FLOW_TEST_ACCESS_FILE;
const cfg=enabled?JSON.parse(fs.readFileSync(process.env.FLOW_TEST_ACCESS_FILE)):{};
const root=process.env.FLOW_TEST_ORIGIN||'http://127.0.0.1:3018',gateway=process.env.FLOW_TEST_GATEWAY||'http://172.19.0.1:1889';
const cookies={};
async function login(role){const r=await fetch(root+'/api/auth/login',{method:'POST',headers:{Origin:root,'Content-Type':'application/json'},body:JSON.stringify({login:'flow-'+role,password:cfg.adminPassword})});assert.equal(r.status,200);cookies[role]=r.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');}
async function call(url,method='GET',body,role='admin',withOrigin=true){const r=await fetch((url.startsWith('/api/flow/')?root:gateway)+url,{method,headers:{Accept:'application/json','Content-Type':'application/json','Node-RED-API-Version':'v2',Cookie:cookies[role]||'',...(withOrigin?{Origin:root}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(85000)});const text=await r.text();let data;try{data=JSON.parse(text);}catch{data={text};}return {status:r.status,data};}
test('real gateway HTTP/WebSocket inputs, CSRF, Viewer restrictions and Linux FEFO',{skip:!enabled,timeout:180000},async()=>{
 await login('admin');await login('viewer');
 const created=await call('/api/flow/projects','POST',{name:'Gateway input security acceptance'});assert.equal(created.status,200);
 const id=created.data.id,base=`/flow/editor/${id}/dev/`;
 try{
  assert.equal((await call(`/api/flow/projects/${id}/members`,'PUT',{userId:cfg.users.viewer,role:'viewer'})).status,200);
  const current=await call(base+'flows');assert.equal(current.status,200,JSON.stringify(current));
  const flows=[{id:'input-tab',type:'tab',label:'Actual gateway inputs'},
   {id:'http-in',type:'http in',z:'input-tab',url:'/manual',method:'get',x:100,y:100,wires:[['http-map']]},
   {id:'http-map',type:'change',z:'input-tab',rules:[{t:'set',p:'payload',pt:'msg',to:'{"actual":true,"internalAuthHeader":$exists(req.headers."x-scada-runtime-token")}',tot:'jsonata'}],x:300,y:100,wires:[['http-out']]},
   {id:'http-out',type:'http response',z:'input-tab',statusCode:'200',headers:{},x:500,y:100,wires:[]},
   {id:'ws-config',type:'websocket-listener',path:'/echo',wholemsg:'false'},
   {id:'ws-in',type:'websocket in',z:'input-tab',server:'ws-config',client:'',x:100,y:200,wires:[['ws-map']]},
   {id:'ws-map',type:'change',z:'input-tab',rules:[{t:'set',p:'payload',pt:'msg',to:'"real:" & payload',tot:'jsonata'}],x:300,y:200,wires:[['ws-out']]},
   {id:'ws-out',type:'websocket out',z:'input-tab',server:'ws-config',client:'',x:500,y:200,wires:[]},
   {id:'expiry-in',type:'inject',z:'input-tab',props:[{p:'payload'}],payload:JSON.stringify({asOf:'2026-10-19',selectedBatch:'expired',batches:[{id:'expired',expiresAt:'2025-01-01'},{id:'old',expiresAt:'2027-01-01'},{id:'fresh',expiresAt:'2028-01-01'}]}),payloadType:'json',x:100,y:300,wires:[['expiry-check']]},
   {id:'expiry-check',type:'scada-fefo',z:'input-tab',x:300,y:300,wires:[['expiry-result']]},
   {id:'expiry-result',type:'debug',z:'input-tab',active:true,tosidebar:true,complete:'payload',x:500,y:300,wires:[]}];
  const deployed=await call(base+'flows','POST',{rev:current.data.rev,scadaRevision:0,flows});assert.equal(deployed.status,200,JSON.stringify(deployed));
  assert.equal((await call(base+'hooks/manual','GET',undefined,'admin',false)).status,403);
  assert.equal((await call(base+'hooks/manual','GET',undefined,'viewer')).status,403);
  assert.equal((await call(base+'hooks/manual','GET',undefined,'none')).status,401);
  const actual=await call(base+'hooks/manual');assert.equal(actual.status,200);assert.deepEqual(actual.data,{actual:true,internalAuthHeader:false});
  const socket=new WebSocket(gateway.replace('http','ws')+base+'hooks/echo',{headers:{Cookie:cookies.admin,Origin:root}});
  await once(socket,'open');socket.send('hello');const [message]=await once(socket,'message');assert.equal(message.toString(),'real:hello');socket.close();
  const denied=new WebSocket(gateway.replace('http','ws')+base+'hooks/echo',{headers:{Cookie:cookies.viewer,Origin:root}});denied.on('error',()=>{});
  const status=await new Promise(resolve=>denied.once('unexpected-response',(_req,response)=>{response.resume();resolve(response.statusCode);denied.terminate();}));assert.equal(status,403);
  assert.equal((await call(base+'inject/expiry-in','POST',{})).status,200);await new Promise(resolve=>setTimeout(resolve,150));
  const observed=(await call(base+'scada/node/expiry-result')).data.input.msg.payload;
  assert.equal(observed.preferredBatch,'old');assert.equal(observed.violation,true);assert.equal(observed.expiredBatches[0].id,'expired');
 }finally{await call(`/api/flow-runtime/${id}/dev/stop`,'POST',{});await call('/api/flow/projects/'+id,'DELETE');}
});
