// Trusted control plane. This process never executes customer Function code.
const http=require('node:http');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const fs=require('node:fs');
const path=require('node:path');
const proxy=require('http-proxy').createProxyServer({ws:true});
const {scope,scopedKey,sign,permission,operation,assertAdminRoute,validateDeployment}=require('./security.cjs');
const docker=promisify(execFile),running=new Map(),locks=new Set();
let provisioning=Promise.resolve();
const secret=process.env.FLOW_CONTROL_SECRET,backend=process.env.FLOW_BACKEND_URL||'http://127.0.0.1:3017';
const origin=process.env.FLOW_PUBLIC_ORIGIN||'https://edi.scadasystem.io';
const image=process.env.FLOW_RUNTIME_IMAGE||'scada-flow-runtime:5.0.8';
const local=process.env.FLOW_TEST_MODE==='1'?require('./test-provisioner.cjs'):null;
const authCache=new Map();
if(!secret||secret.length<32)throw new Error('FLOW_CONTROL_SECRET must have at least 32 characters');
const fail=(status,message)=>Object.assign(new Error(message),{status});
async function command(args){return (await docker('docker',args,{timeout:90000,maxBuffer:1024*1024})).stdout.trim();}
function names(id,env){const key=scope(id,env);return {container:'scada-flow-'+key,network:'sf-'+key,volume:'sf-data-'+key};}
function base(id,env){return `/flow/editor/${id}/${env}/`;}
function json(res,code,value){res.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));}
async function body(req){let count=0,chunks=[];for await(const chunk of req){count+=chunk.length;if(count>2*1024*1024)throw fail(413,'Request too large');chunks.push(chunk);}try{return JSON.parse(Buffer.concat(chunks).toString()||'{}');}catch{throw fail(400,'Invalid JSON');}}
function checkOrigin(req){if(req.headers.origin&&req.headers.origin!==origin)throw fail(403,'Cross-origin request denied');if(!['GET','HEAD','OPTIONS'].includes(req.method)&&req.headers.cookie&&req.headers.origin!==origin&&req.headers['sec-fetch-site']!=='same-origin')throw fail(403,'Same-origin proof required');}
function checkHookOrigin(req){if(req.headers.cookie&&req.headers.origin!==origin&&req.headers['sec-fetch-site']!=='same-origin')throw fail(403,'Same-origin proof is required for runtime inputs, including GET');}
function headers(req,extra={}){return {Accept:'application/json',Cookie:req.headers.cookie||'',Authorization:req.headers.authorization||'',Origin:origin,'X-Forwarded-Host':new URL(origin).host,'X-Forwarded-Proto':new URL(origin).protocol.slice(0,-1),...extra};}
async function api(req,url,method='GET',value,internal=false){
 const response=await fetch(backend+'/api/flow/'+url,{method,headers:headers(req,{'Content-Type':'application/json',...(internal?{'X-Flow-Control':secret}:{})}),body:value===undefined?undefined:JSON.stringify(value),signal:AbortSignal.timeout(15000),redirect:'error'});
 const data=await response.json().catch(()=>({error:'Backend request failed'}));if(!response.ok)throw fail(response.status,data.error||'Access denied');return data;
}
async function authorize(req,id,env){
 const cacheKey=require('node:crypto').createHash('sha256').update((req.headers.cookie||'')+'|'+(req.headers.authorization||'')+'|'+id+'|'+env).digest('hex');
 const cached=authCache.get(cacheKey);if(cached&&cached.until>Date.now())return cached.value;
 const value=await api(req,`projects/${id}/access?env=${env}`);if(authCache.size>500)authCache.clear();authCache.set(cacheKey,{value,until:Date.now()+5000});return value;
}
async function ensure(id,env){
 if(local)return local.ensure(id,env,secret);
 const key=scope(id,env);if(running.has(key))return running.get(key);
 const promise=provisioning.then(async()=>{
  const n=names(id,env),found=await command(['ps','-a','--filter',`name=^/${n.container}$`,'--format','{{.Names}}']);
  const active=(await command(['ps','--filter','label=io.scada.flow.runtime=1','--format','{{.Names}}'])).split('\n').filter(Boolean);
  const current=await command(['ps','--filter',`name=^/${n.container}$`,'--format','{{.Names}}']);
  if(!current && active.length>=Number(process.env.FLOW_MAX_RUNTIMES||3))throw fail(503,'Runtime capacity reached. Stop an unused environment before starting another.');
  if(!found){
   try{await command(['network','inspect',n.network]);}catch{await command(['network','create','--internal','--label','io.scada.flow.runtime=1',n.network]);}
   await command(['volume','create','--label','io.scada.flow.runtime=1',n.volume]);
   await command(['run','--rm','--network','none','--user','0','--cap-drop','ALL','--cap-add','CHOWN','--cap-add','DAC_OVERRIDE','-v',`${n.volume}:/data`,'--entrypoint','chown',image,'-R','1000:1000','/data']);
   await command(['run','-d','--name',n.container,'--label','io.scada.flow.runtime=1','--restart','unless-stopped','--init','--network',n.network,'--memory','192m','--memory-swap','256m','--cpus','0.35','--pids-limit','128','--read-only','--tmpfs','/tmp:rw,noexec,nosuid,size=64m','--cap-drop','ALL','--security-opt','no-new-privileges:true','--log-opt','max-size=10m','--log-opt','max-file=3','-v',`${n.volume}:/data`,'-e',`FLOW_PROJECT_ID=${id}`,'-e',`FLOW_ENVIRONMENT=${env}`,'-e',`FLOW_RUNTIME_KEY=${scopedKey(secret,id,env)}`,'-e',`FLOW_CONNECTOR_URL=${process.env.FLOW_CONNECTOR_URL||''}`,image]);
  }else if(!current)await command(['start',n.container]);
  const address=await command(['inspect','-f',`{{(index .NetworkSettings.Networks "${n.network}").IPAddress}}`,n.container]);
  if(!/^\d+\.\d+\.\d+\.\d+$/.test(address))throw fail(503,'Runtime has no isolated address');
  const target='http://'+address+':1880';
  const readyDeadline=Date.now()+70000;
  while(Date.now()<readyDeadline){try{const response=await fetch(target+'/health',{signal:AbortSignal.timeout(1500)});if(response.ok)return target;}catch{}await new Promise(resolve=>setTimeout(resolve,500));}
  throw fail(503,'Runtime did not become ready');
 });provisioning=promise.catch(()=>{});running.set(key,promise);try{return await promise;}catch(e){running.delete(key);throw e;}
}
async function runtime(target,id,env,identity,url,method='GET',value){
 const response=await fetch(target+base(id,env)+url,{method,headers:{Accept:'application/json','Content-Type':'application/json','Node-RED-API-Version':'v2','x-scada-runtime-token':sign(identity,scopedKey(secret,id,env))},body:value===undefined?undefined:JSON.stringify(value),signal:AbortSignal.timeout(30000)});
 const text=await response.text();let data;try{data=JSON.parse(text||'{}');}catch{data={message:text.slice(0,500)};}
 if(!response.ok)throw fail(response.status,data.message||data.error||'Runtime rejected the request');return data;
}
async function waitDeployment(target,id,env,identity,rev){
 const deadline=Date.now()+45000;
 while(Date.now()<deadline){const state=await runtime(target,id,env,identity,'scada/deployment');if(state.revision===rev)return;await new Promise(resolve=>setTimeout(resolve,100));}
 throw fail(503,'Node-RED did not confirm activation of this revision');
}
async function deploy(req,target,id,env,identity,input,label){
 if(!permission(identity.role,'deploy',env))throw fail(403,'Deploy permission denied');
 validateDeployment(input,identity);
 const key=scope(id,env);if(locks.has(key))throw fail(409,'Another deployment is in progress');locks.add(key);
 try{
  const pending=await api(req,`projects/${id}/draft-secrets?env=${env}`,'GET',undefined,true);
  if(input.scadaRevision!==pending.revision)throw fail(409,'Draft changed. Reload or save your draft before deployment.');
  if(!label?.startsWith('Rollback '))input.flows=input.flows.map(node=>pending.credentials[node.id]?{...node,credentials:{...pending.credentials[node.id],...node.credentials}}:node);
  const installed=await runtime(target,id,env,identity,'nodes');
  const types=new Set(['tab','subflow','group','junction']);
  for(const set of installed)if(set.enabled!==false)for(const type of set.types||[])types.add(type);
  const subflows=new Set(input.flows.filter(node=>node.type==='subflow').map(node=>'subflow:'+node.id));
  for(const node of input.flows)if(!types.has(node.type)&&!subflows.has(node.type))throw fail(400,'Node type is unavailable in this runtime: '+node.type);
  const previous=await runtime(target,id,env,identity,'flows');
  const previousSnapshot=await runtime(target,id,env,{...identity,service:true},'scada/snapshot');
  const result=await runtime(target,id,env,identity,'flows','POST',input);
  let recorded;
  try{
   await waitDeployment(target,id,env,identity,result.rev);
   // Read the encrypted credential envelope only after native activation completes.
   const snapshot=await runtime(target,id,env,{...identity,service:true},'scada/snapshot');
   recorded=await api(req,`projects/${id}/versions?env=${env}`,'POST',{flows:input.flows,credentials:snapshot.credentials,runtimeRev:result.rev,label:label||'Deploy',draftRevision:input.scadaRevision},true);
  }
  catch(error){
   try{await runtime(target,id,env,identity,'flows','POST',{rev:result.rev,flows:previous.flows,credentials:previousSnapshot.credentials});}
   catch{console.error('CRITICAL: publication audit and runtime compensation failed',id,env);}
   throw error;
  }
  return {...result,draftRevision:recorded.draftRevision};
 }finally{locks.delete(key);}
}
async function handle(req,res){
 const url=new URL(req.url,origin);
 if(url.pathname==='/internal/connector/http'&&req.method==='POST'){
  const input=await body(req);
  try{
   const result=await require('./http-connector.cjs').execute(input,req.headers['x-scada-runtime-token'],secret);
   return json(res,200,result);
  }catch{return json(res,500,{error:'Проверьте конфигурацию HTTP на шлюзе'});}
 }
 if(url.pathname==='/internal/connector/documents'&&req.method==='POST'){
  const result=await require('./document-feed.cjs').documentFeed(await body(req),req.headers['x-scada-runtime-token'],secret);
  return json(res,result.status,result);
 }
 if(url.pathname==='/internal/connector/wms'&&req.method==='POST'){
  const input=await body(req),token=req.headers['x-scada-runtime-token'];
  const identity=require('./security.cjs').verify(token,scopedKey(secret,input.project,input.environment),input.project,input.environment);
  if(!identity||!identity.service)throw fail(401,'Scoped runtime identity required');
  const response=await fetch(backend+'/api/flow-service/wms',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+secret},body:JSON.stringify({project:input.project,environment:input.environment,gtin:input.gtin}),signal:AbortSignal.timeout(15000)});
  return json(res,response.status,await response.json());
 }
 checkOrigin(req);
 if(url.pathname==='/health')return json(res,200,{status:'ready',engine:'Node-RED 5.0.8'});
 const match=url.pathname.match(/^\/(?:flow\/editor|api\/flow-runtime)\/([0-9a-f-]{36})\/(dev|staging|production)(\/.*)?$/i);
 if(!match)throw fail(404,'Runtime route not found');
 const [,id,env]=match,identity=await authorize(req,id,env),editor=url.pathname.startsWith('/flow/editor/');
 const relative=(match[3]||'/').replace(/^\//,'');
 if(editor&&relative.startsWith('hooks/'))checkHookOrigin(req);
 assertAdminRoute(req.method,'/'+relative,identity,env);
 if(!editor && relative==='status'){
  const n=names(id,env),state=local?local.status(id,env):await command(['ps','-a','--filter',`name=^/${n.container}$`,'--format','{{.State}}']);
  let metrics;
  let flowState;
  if(state==='running'){try{const target=await ensure(id,env);metrics=await runtime(target,id,env,identity,'scada/metrics');flowState=(await runtime(target,id,env,identity,'flows/state')).state;}catch{}}
  if(state!=='running')running.delete(scope(id,env));
  const effectiveState=state==='running'?(flowState==='start'?'running':flowState==='stop'?'flows-stopped':'starting-or-unavailable'):state||'not-created';
  return json(res,200,{state:effectiveState,flowState,environment:env,engine:'Node-RED 5.0.8',isolated:true,metrics});
 }
 if(!editor && relative==='stop' && req.method==='POST'){
  if(!permission(identity.role,env==='production'?'admin':'operate',env))throw fail(403,'Stop permission denied');
  if(local)await local.stop(id,env);else await command(['stop','--time','20',names(id,env).container]);running.delete(scope(id,env));return json(res,200,{state:'stopped'});
 }
 if(editor && relative==='scada/http-profiles' && req.method==='GET'){
  try{return json(res,200,require('./http-connector.cjs').options(id,env));}
  catch{return json(res,500,{error:'Проверьте FLOW_HTTP_PROFILES'});}
 }
 if(editor && relative==='scada/draft')return json(res,200,await api(req,`projects/${id}/draft?env=${env}`,req.method==='GET'?'GET':'PUT',req.method==='GET'?undefined:await body(req)));
 if(editor && relative==='scada/policy')return json(res,200,await api(req,`projects/${id}?env=${env}`,req.method==='GET'?'GET':'PUT',req.method==='GET'?undefined:await body(req)));
 if(editor && relative==='scada/versions')return json(res,200,await api(req,`projects/${id}/versions?env=${env}`));
 if(editor && relative==='scada/audit')return json(res,200,await api(req,`projects/${id}/audit?env=${env}`));
 if(editor && relative==='scada/library')return json(res,200,await api(req,'blocks?env='+env,req.method==='GET'?'GET':'POST',req.method==='GET'?undefined:{...await body(req),projectId:id}));
 if(editor && relative==='scada/restore-draft')return json(res,200,await api(req,`projects/${id}/restore?env=${env}`,'POST',await body(req)));
 if(editor && relative==='scada/snapshot')throw fail(403,'Internal runtime endpoint');
 if(editor&&!permission(identity.role,operation(req.method,'/'+relative),env))throw fail(403,'Operation denied');
 if(!permission(identity.role,'operate',env)){
  const state=local?local.status(id,env):await command(['ps','--filter',`name=^/${names(id,env).container}$`,'--format','{{.State}}']);
  if(state!=='running')throw fail(403,'Starting a runtime requires Editor, Operator or Admin permission');
 }
 const target=await ensure(id,env);
 if(!editor && relative==='start')return json(res,200,{state:'running',editor:base(id,env)});
 if(!editor)throw fail(404,'Unknown runtime action');
 if(relative===''){
  if(!url.pathname.endsWith('/')&&!local){res.writeHead(301,{Location:base(id,env)+url.search});res.end();return;}
  // Next development rewrites normalize the trailing slash; native editor assets require it.
  req.url=base(id,env)+url.search;
 }
 if(relative==='scada/rollback'&&req.method==='POST'){
  if(!permission(identity.role,'deploy',env))throw fail(403,'Deploy permission denied');
  const input=await body(req),version=await api(req,`projects/${id}/version?env=${env}&version=${encodeURIComponent(input.version)}`,'GET',undefined,true);
  const current=await runtime(target,id,env,identity,'flows');
  if(input.rev!==current.rev)throw fail(409,'Runtime changed. Reload before rollback.');
  return json(res,200,await deploy(req,target,id,env,identity,{rev:current.rev,flows:version.graph,credentials:version.credentials,scadaRevision:input.scadaRevision},'Rollback '+input.version));
 }
 if(relative==='flows'&&req.method==='POST')return json(res,200,await deploy(req,target,id,env,identity,await body(req)));
 if(!permission(identity.role,operation(req.method,'/'+relative),env))throw fail(403,'Operation denied');
 // Never send the SCADA session, user bearer tokens or spoofable headers to customer runtimes.
 delete req.headers.cookie;delete req.headers.authorization;delete req.headers['x-flow-control'];
 req.headers['x-scada-runtime-token']=sign(identity,scopedKey(secret,id,env));
 proxy.web(req,res,{target,changeOrigin:true});
}
proxy.on('error',(_error,_req,res)=>{if(res.writeHead&&!res.headersSent)json(res,502,{error:'Runtime connection failed'});else res.destroy();});
const server=http.createServer((req,res)=>handle(req,res).catch(e=>{
 if(e.status===401&&req.method==='GET'&&/^\/flow\/editor\/[^/]+\/[^/]+\/?$/.test(req.url)){res.writeHead(302,{Location:'/login?next='+encodeURIComponent(req.url)});res.end();return;}
 if(local&&!e.status)console.error(e);
 json(res,e.status||503,{error:e.status?e.message:'Runtime control plane unavailable'});
}));
server.on('upgrade',async(req,socket,head)=>{
 try{
  checkOrigin(req);const match=req.url.match(/^\/flow\/editor\/([0-9a-f-]{36})\/(dev|staging|production)\/(comms(?:\?|$)|hooks\/)/i);
  if(!match)throw fail(404,'Not found');const [,id,env]=match,identity=await authorize(req,id,env);
  if(match[3].startsWith('hooks/'))checkHookOrigin(req);
  if(match[3].startsWith('hooks/')&&!permission(identity.role,'operate',env))throw fail(403,'Operator permission required');
  if(!permission(identity.role,'operate',env)){
   const state=local?local.status(id,env):await command(['ps','--filter',`name=^/${names(id,env).container}$`,'--format','{{.State}}']);
   if(state!=='running')throw fail(403,'Runtime is stopped');
  }
  const target=await ensure(id,env);
  delete req.headers.cookie;delete req.headers.authorization;req.headers['x-scada-runtime-token']=sign(identity,scopedKey(secret,id,env));
  proxy.ws(req,socket,head,{target,changeOrigin:true});
  // Reconnect periodically so revoked roles and sessions cannot keep a debug stream alive.
  const timer=setTimeout(()=>socket.destroy(),60000);socket.on('close',()=>clearTimeout(timer));
 }catch{socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');socket.destroy();}
});
server.listen(Number(process.env.PORT||1888),process.env.FLOW_BIND||'127.0.0.1');
