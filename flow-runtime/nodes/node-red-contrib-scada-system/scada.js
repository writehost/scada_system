const crypto=require('node:crypto');
function gtinCheck(value){if(!/^\d{14}$/.test(value))return false;let sum=0;for(let i=0;i<13;i++)sum+=Number(value[i])*(i%2===0?3:1);return (10-sum%10)%10===Number(value[13]);}
function parseGS1(raw){
 if(typeof raw!=='string')throw new Error('Expected a GS1 DataMatrix string');
 let code=raw.replace(/^\]d2/,'').replace(/\((\d{2,4})\)/g,'$1');
 const match=code.match(/^01(\d{14})21([^\x1d]+)(?:\x1d|$)/);
 if(!match)return {raw,valid:false,reason:'Expected AI 01 (GTIN) followed by AI 21 (serial)',verification:'structure-only'};
 const serial=match[2],gtin=match[1],valid=gtinCheck(gtin)&&serial.length>0&&serial.length<=20;
 return {raw,gtin,serial,valid,reason:valid?'GS1 structure and GTIN checksum valid':'Invalid GTIN checksum or serial length',verification:'structure-only'};
}
function fefo(payload){
 if(!payload||!Array.isArray(payload.batches))throw new Error('payload.batches must be an array');
 const batches=payload.batches.map(b=>({...b}));
 for(const b of batches)if(!Number.isFinite(Date.parse(b.expiresAt||b.producedAt)))throw new Error('Every batch needs a valid expiresAt or producedAt date');
 const asOf=payload.asOf?Date.parse(payload.asOf):Date.now();if(!Number.isFinite(asOf))throw new Error('asOf must be a valid reference date');
 const expiredBatches=batches.filter(batch=>batch.expiresAt&&Date.parse(batch.expiresAt)<=asOf);
 const prioritizedBatches=batches.filter(batch=>!expiredBatches.includes(batch)).sort((a,b)=>Date.parse(a.expiresAt||a.producedAt)-Date.parse(b.expiresAt||b.producedAt));
 const preferredBatch=prioritizedBatches[0]?.id||null;
 return {...payload,expiredBatches,prioritizedBatches,preferredBatch,violation:!!(payload.selectedBatch&&payload.selectedBatch!==preferredBatch)};
}
let connector=null;
module.exports=function(RED){
 function register(type,handler){RED.nodes.registerType(type,function(config){
  RED.nodes.createNode(this,config);const node=this;
  node.on('input',async function(msg,send,done){send=send||node.send.bind(node);try{await handler(node,config,msg,send);node.status({fill:'green',shape:'dot',text:'processed'});done?.();}catch(error){node.status({fill:'red',shape:'ring',text:error.message.slice(0,60)});if(done)done(error);else node.error(error,msg);}});
 });}
 register('scada-gs1',(_node,_cfg,msg,send)=>{msg.code=parseGS1(typeof msg.payload==='string'?msg.payload:msg.payload?.datamatrix);send(msg);});
 register('scada-verify-gs1',(_node,_cfg,msg,send)=>{if(!msg.code)throw new Error('Parse GS1 first');msg.payload={...(typeof msg.payload==='object'?msg.payload:{}),valid:msg.code.valid,gtin:msg.code.gtin,verification:'structure-only'};send(msg);});
 register('scada-fefo',(node,_cfg,msg,send)=>{msg.payload=fefo(msg.payload);if(msg.payload.violation)node.warn('FEFO violation: selected batch is not the oldest eligible batch');send(msg);});
 register('scada-test-lookup',(_node,_cfg,msg,send)=>{const catalogue=msg.testCatalogue||msg.payload?.testCatalogue;if(!Array.isArray(catalogue))throw new Error('Test adapter requires msg.testCatalogue fixture data');msg.item=catalogue.find(item=>item.gtin===msg.code?.gtin)||null;msg.adapter='test';send(msg);});
 register('scada-test-cell',(_node,_cfg,msg,send)=>{const cells=msg.testCells||msg.payload?.testCells;if(!Array.isArray(cells))throw new Error('Test adapter requires msg.testCells fixture data');msg.suggestedCell=cells.find(cell=>Number(cell.capacity)>Number(cell.used))?.id||null;msg.adapter='test';send(msg);});
 register('scada-test-notify',(node,_cfg,msg,send)=>{msg.notification={adapter:'test',delivered:false,message:msg.payload,recordedAt:new Date().toISOString()};node.warn('TEST notification recorded locally; no external delivery');send(msg);});
 register('scada-record-event',(node,_cfg,msg,send)=>{const records=node.context().get('events')||[];records.push({time:new Date().toISOString(),payload:msg.payload});node.context().set('events',records.slice(-200));msg.eventRecorded=true;send(msg);});
 register('scada-wms-lookup',async(_node,_cfg,msg,send)=>{
  if(!connector?.url)throw new Error('No approved WMS connector gateway is configured');
  const {url,project,environment,key}=connector;
  const claims=Buffer.from(JSON.stringify({id:project,environment,role:'operator',service:true,exp:Date.now()+30000})).toString('base64url');
  const token=claims+'.'+crypto.createHmac('sha256',key).update(claims).digest('base64url');
  const response=await fetch(url+'/internal/connector/wms',{method:'POST',headers:{'Content-Type':'application/json','x-scada-runtime-token':token},body:JSON.stringify({project,environment,gtin:msg.code?.gtin||msg.payload?.gtin}),signal:AbortSignal.timeout(15000)});
  const data=await response.json();if(!response.ok)throw new Error(data.error||'WMS lookup failed');msg.item=data.item;msg.adapter='live-read-only';send(msg);
 });
};
module.exports.parseGS1=parseGS1;module.exports.fefo=fefo;module.exports.gtinCheck=gtinCheck;
module.exports.configureRuntime=value=>{connector=value;};
