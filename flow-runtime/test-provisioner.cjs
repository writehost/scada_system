// Local development tests only. Production always uses isolated Docker runtimes.
const {spawn}=require('node:child_process');const fs=require('node:fs');const path=require('node:path');const os=require('node:os');
const {scope,scopedKey}=require('./security.cjs');
if(process.env.NODE_ENV!=='test'||!['127.0.0.1','localhost'].includes(process.env.FLOW_BIND||'127.0.0.1'))throw new Error('Local runtime provisioner is restricted to loopback NODE_ENV=test');
const instances=new Map();let nextPort=3260;
const alive=child=>child.exitCode===null&&child.signalCode===null;
async function ensure(project,env,secret){
 const name=scope(project,env),old=instances.get(name);if(old&&alive(old.child))return old.target;
 const live=[...instances.values()].filter(i=>alive(i.child));if(live.length>=Number(process.env.FLOW_MAX_RUNTIMES||3))throw Object.assign(new Error('Runtime capacity reached'),{status:503});
 const port=nextPort++,target='http://127.0.0.1:'+port,data=path.join(process.env.FLOW_TEST_DATA_DIR||path.join(os.tmpdir(),'scada-flow-platform-test'),name);fs.mkdirSync(data,{recursive:true});
 const childEnv={...process.env,NODE_ENV:'test',PORT:String(port),FLOW_BIND:'127.0.0.1',FLOW_PROJECT_ID:project,FLOW_ENVIRONMENT:env,FLOW_DATA_DIR:data,FLOW_RUNTIME_KEY:scopedKey(secret,project,env)};
 for(const key of ['FLOW_WMS_DOCUMENTS','FLOW_CONTROL_SECRET','DATABASE_URL','PG_URL','EDI_AUTH_SECRET','EDI_SECRET_KEY','SCADA_ID_EDI_CLIENT_SECRET'])delete childEnv[key];
 const child=spawn(process.execPath,[path.join(__dirname,'server.cjs')],{env:childEnv,stdio:['ignore','pipe','pipe']});
 let logs='';child.stdout.on('data',d=>logs+=d);child.stderr.on('data',d=>logs+=d);instances.set(name,{child,target});
 for(let i=0;i<100;i++){if(child.exitCode!==null)throw new Error(logs);try{if((await fetch(target+'/health')).ok)return target;}catch{}await new Promise(r=>setTimeout(r,200));}throw new Error('Local Node-RED did not start: '+logs.slice(-1000));
}
function status(project,env){const value=instances.get(scope(project,env));return !value?'not-created':alive(value.child)?'running':'exited';}
async function stop(project,env){const value=instances.get(scope(project,env));if(value&&alive(value.child)){value.child.kill('SIGTERM');await new Promise(resolve=>value.child.once('exit',resolve));}}
process.on('exit',()=>{for(const value of instances.values())if(alive(value.child))value.child.kill('SIGTERM');});
module.exports={ensure,status,stop};
