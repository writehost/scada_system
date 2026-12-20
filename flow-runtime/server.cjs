const express=require('express');
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const RED=require('node-red');
const {verify,permission,operation,assertAdminRoute,validateDeployment}=require('./security.cjs');
const project=process.env.FLOW_PROJECT_ID,environment=process.env.FLOW_ENVIRONMENT;
const base=process.env.FLOW_BASE_PATH || `/flow/editor/${project}/${environment}/`;
const key=process.env.FLOW_RUNTIME_KEY;
if(!project||!environment||!key||key.length<32)throw new Error('Runtime identity/key must be configured');
// Do not expose authentication material through native $env()/environment properties.
delete process.env.FLOW_RUNTIME_KEY;delete process.env.FLOW_CONTROL_SECRET;
const data=process.env.FLOW_DATA_DIR||'/data';fs.mkdirSync(data,{recursive:true});
fs.mkdirSync(path.join(data,'files'),{recursive:true});
require('./nodes/node-red-contrib-scada-system/scada.js').configureRuntime({project,environment,key,url:process.env.FLOW_CONNECTOR_URL||''});
require('./nodes/node-red-contrib-scada-system/documents.js').configureRuntime({project,environment,key,url:process.env.FLOW_CONNECTOR_URL||''});
require('./nodes/node-red-contrib-scada-system/http.js').configureRuntime({project,environment,key,url:process.env.FLOW_CONNECTOR_URL||''});
const app=express(),server=http.createServer(app);
const metrics={received:0,delivered:0,errors:0,warnings:0,startedAt:Date.now()};let ready=false;
const deployment={revision:null,completedAt:null};
app.disable('x-powered-by');
app.get('/health',(_req,res)=>res.status(ready?200:503).json({status:ready?'ready':'starting',version:require('node-red/package.json').version,project,environment}));
function identity(req){return verify(req.headers['x-scada-runtime-token'],key,project,environment);}
function gate(req,res,next){
 const user=identity(req);
 if(!user)return res.status(401).json({error:'SCADA authentication required'});
 req.scada=user;
 try{assertAdminRoute(req.method,req.path,user,environment);}catch(e){return res.status(e.status).json({error:e.message});}
 if(!permission(user.role,operation(req.method,req.path),environment))return res.status(403).json({error:'Flow permission denied'});
 if(/^\/(nodes|plugins|auth\/token)(\/|$)/.test(req.path)&&!['GET','HEAD'].includes(req.method))return res.status(403).json({error:'Only approved platform releases can change modules'});
 next();
}
app.use(base,gate);
app.use(base,express.json({limit:'2mb'}));
app.use(base,(req,res,next)=>{
 if(req.method==='POST'&&req.path==='/flows'){
  try{validateDeployment(req.body,req.scada);}catch(e){return res.status(e.status||400).json({code:'flow_policy',message:e.message});}
 }
 next();
});
app.get(base+'scada/session',(req,res)=>res.json({project,environment,role:req.scada.role,allowCode:req.scada.allowCode,version:require('node-red/package.json').version}));
app.get(base+'scada/metrics',(_req,res)=>res.json({...metrics,uptime:process.uptime(),memory:process.memoryUsage().rss,environment,version:require('node-red/package.json').version}));
app.get(base+'scada/deployment',(_req,res)=>res.json(deployment));
app.get(base+'scada/snapshot',(req,res)=>{
 if(!req.scada.service)return res.status(403).end();
 const file=path.join(data,'flows_cred.json');
 res.json({credentials:fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{}});
});
app.get(base+'scada/export',(_req,res)=>{
 // Node-RED's public Admin API is used by the gateway for all flow operations.
 res.status(404).end();
});
RED.init(server,{
 httpAdminRoot:base,httpNodeRoot:base+'hooks/',userDir:data,flowFile:'flows.json',
 credentialSecret:key,uiHost:'0.0.0.0',telemetry:{enabled:false},
 nodesDir:path.join(__dirname,'nodes'),
 nodesExcludes:['90-exec.js','23-watch.js','28-tail.js'],
 contextStorage:{default:{module:'localfilesystem',config:{flushInterval:10}}},
 functionExternalModules:false,functionTimeout:5,
 externalModules:{autoInstall:false,palette:{allowInstall:false,allowUpload:false,allowList:['node-red','node-red-contrib-scada-system','node-red-contrib-modbus','node-red-contrib-opcua'],denyList:[]},modules:{allowInstall:false,allowList:[],denyList:['*']}},
 runtimeState:{enabled:true,ui:true},
 adminAuth:{type:'credentials',tokenHeader:'x-scada-runtime-token',users:async()=>null,authenticate:async()=>null,tokens:async token=>{
  const user=verify(token,key,project,environment);if(!user)return null;
  const permissions=['flows.read','nodes.read','settings.read','settings.write','library.read','comms.read','status.read','credentials.read','plugins.read'];
  if(permission(user.role,'edit',environment))permissions.push('library.write','flows.write');
  if(permission(user.role,'operate',environment))permissions.push('inject.write','debug.write');
  return {username:String(user.userId),permissions};
 }},
 httpNodeMiddleware:(req,res,next)=>{const user=req.scada||identity(req);if(!user)return res.status(401).end();delete req.headers['x-scada-runtime-token'];next();},
 webSocketNodeVerifyClient:info=>{const user=identity(info.req);delete info.req.headers['x-scada-runtime-token'];return !!user&&permission(user.role,'operate',environment);},
 editorTheme:{page:{title:'SCADA Flow',css:path.join(__dirname,'theme.css'),scripts:[path.join(__dirname,'editor.js')]},header:{title:'SCADA Flow',url:'/flow',image:path.join(__dirname,'logo.svg')},deployButton:{type:'default',label:'Deploy'},tours:false,userMenu:false,projects:{enabled:false},palette:{theme:[{category:'.*',type:'.*',color:'#171c19'},{category:'.*',type:'inject|scada-event',color:'#263314'}]},codeEditor:{lib:'monaco',options:{theme:'vs-dark'}},menu:{'menu-item-help':{label:'SCADA Flow documentation',url:'/flow/documentation'}}},
 logging:{console:{level:'info',metrics:false,audit:true}}
});
app.use(base+'hooks/',RED.httpNode);
const recent=new Map();let traceCount=0,traceWindow=Date.now();
function sanitized(value,depth=0,seen=new Set()){
 if(depth>5)return '[depth limit]';if(value===null||typeof value!=='object')return typeof value==='string'?value.slice(0,4000):value;
 if(seen.has(value))return '[circular]';seen.add(value);
 if(Buffer.isBuffer(value))return {type:'Buffer',length:value.length};
 if(Array.isArray(value))return value.slice(0,50).map(v=>sanitized(v,depth+1,seen));
 return Object.fromEntries(Object.entries(value).slice(0,80).map(([k,v])=>[k,/password|secret|authorization|cookie|credential|token/i.test(k)?'[redacted]':sanitized(v,depth+1,seen)]));
}
function trace(id,direction,msg){
 if(Date.now()-traceWindow>1000){traceCount=0;traceWindow=Date.now();}if(++traceCount>50)return;
 const data={id,direction,timestamp:Date.now(),msg:{payload:sanitized(msg.payload),topic:msg.topic,_msgid:msg._msgid}};
 recent.set(id+':'+direction,data);if(recent.size>400)recent.delete(recent.keys().next().value);
 RED.events.emit('comms',{topic:'scada/trace',data});
}
RED.hooks.add('onReceive.scada',event=>{metrics.received++;trace(event.destination.id,'input',event.msg);});
RED.hooks.add('postDeliver.scada',event=>{metrics.delivered++;if(event.source)trace(event.source.id,'output',event.msg);});
const logHandler=new (require('node:events').EventEmitter)();logHandler.on('log',entry=>{if(entry.level===20)metrics.errors++;if(entry.level===30)metrics.warnings++;});RED.log.addHandler(logHandler);
app.get(base+'scada/node/:id',(req,res)=>res.json({input:recent.get(req.params.id+':input')||null,output:recent.get(req.params.id+':output')||null}));
app.use(base,RED.httpAdmin);
RED.events.on('runtime-event',event=>{if(event.id==='runtime-deploy'){deployment.revision=event.payload.revision;deployment.completedAt=Date.now();ready=true;}});
server.listen(Number(process.env.PORT||1880),process.env.FLOW_BIND||'0.0.0.0',()=>RED.start().catch(error=>{console.error('Node-RED startup failed',error.message);process.exit(1);}));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>RED.stop().finally(()=>server.close(()=>process.exit(0))));
