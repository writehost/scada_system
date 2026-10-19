// Run inside the isolated acceptance container; never against an industrial device.
const assert=require('node:assert/strict');
const {sign}=require('./security.cjs');
const project=process.env.FLOW_PROJECT_ID,environment=process.env.FLOW_ENVIRONMENT;
const base=`http://127.0.0.1:1880/flow/editor/${project}/${environment}/`;
const token=sign({id:project,environment,role:'admin',userId:'container-acceptance',allowCode:false},process.env.FLOW_RUNTIME_KEY);
async function request(url,method='GET',body){const r=await fetch(base+url,{method,headers:{Accept:'application/json','Content-Type':'application/json','Node-RED-API-Version':'v2','x-scada-runtime-token':token},body:body===undefined?undefined:JSON.stringify(body)});assert.ok(r.ok,`${method} ${url}: ${r.status}`);const text=await r.text();try{return JSON.parse(text||'{}');}catch{return {message:text};}}
(async()=>{
 for(let i=0;i<60;i++){try{if((await fetch('http://127.0.0.1:1880/health')).ok)break;}catch{}await new Promise(r=>setTimeout(r,500));}
 const current=await request('flows');
 if(process.env.FLOW_SMOKE_PHASE==='restore')assert.ok(current.flows.some(n=>n.id==='acceptance-inject'),'Persistent graph was lost');
 else await request('flows','POST',{rev:current.rev,flows:[{id:'acceptance-tab',type:'tab',label:'Isolated container acceptance'},
 {id:'acceptance-inject',type:'inject',z:'acceptance-tab',props:[{p:'payload'}],payload:'{"value":42}',payloadType:'json',x:100,y:100,wires:[['acceptance-change']]},
 {id:'acceptance-change',type:'change',z:'acceptance-tab',rules:[{t:'set',p:'payload.container',pt:'msg',to:'true',tot:'bool'}],x:300,y:100,wires:[['acceptance-debug']]},
 {id:'acceptance-debug',type:'debug',z:'acceptance-tab',active:true,tosidebar:true,complete:'payload',x:500,y:100,wires:[]}]});
 for(let i=0;i<20;i++){try{await request('inject/acceptance-inject','POST',{});break;}catch(error){if(!error.message.endsWith(': 404')||i===19)throw error;await new Promise(r=>setTimeout(r,100));}}
 await new Promise(r=>setTimeout(r,150));
 const observed=await request('scada/node/acceptance-debug');assert.deepEqual(observed.input.msg.payload,{value:42,container:true});
 const inventory=await request('nodes');assert.ok(inventory.some(n=>n.module==='node-red-contrib-opcua'));assert.ok(inventory.some(n=>n.module==='node-red-contrib-modbus'));
 console.log(JSON.stringify({phase:process.env.FLOW_SMOKE_PHASE||'deploy',passed:true,engine:'Node-RED 5.0.8',observed:observed.input.msg.payload,installedNodeSets:inventory.length,metrics:await request('scada/metrics')}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
