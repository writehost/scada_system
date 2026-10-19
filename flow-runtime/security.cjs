const crypto = require('node:crypto');
const environments = ['dev','staging','production'];
function scope(project, env) {
  if (!/^[0-9a-f-]{36}$/i.test(project) || !environments.includes(env)) throw new Error('Invalid runtime scope');
  return `${project}-${env}`;
}
function scopedKey(secret, project, env) { return crypto.createHmac('sha256',secret).update(scope(project,env)).digest('hex'); }
function sign(claims,key) {
  const body=Buffer.from(JSON.stringify({...claims,exp:Date.now()+90000})).toString('base64url');
  return body+'.'+crypto.createHmac('sha256',key).update(body).digest('base64url');
}
function verify(token,key,project,env) {
  try {
    const [body,signature]=String(token||'').split('.'), expected=crypto.createHmac('sha256',key).update(body).digest();
    const supplied=Buffer.from(signature,'base64url');
    if(supplied.length!==expected.length || !crypto.timingSafeEqual(supplied,expected)) return null;
    const value=JSON.parse(Buffer.from(body,'base64url'));
    if(value.exp<Date.now() || value.id!==project || value.environment!==env || !['viewer','editor','operator','admin'].includes(value.role)) return null;
    return value;
  } catch { return null; }
}
function permission(role,op,env) {
  if(role==='admin')return true;
  if(op==='read')return ['viewer','editor','operator'].includes(role);
  if(op==='edit')return role==='editor';
  if(op==='operate')return ['editor','operator'].includes(role);
  return op==='deploy' && env!=='production' && role==='editor';
}
function operation(method,path) {
  if(/^\/hooks(\/|$)/.test(path))return 'operate';
  if(['GET','HEAD','OPTIONS'].includes(method))return 'read';
  if(/^\/(inject|debug|flows\/state|hooks)(\/|$)/.test(path))return 'operate';
  if(path==='/flows')return 'deploy';
  if(path.startsWith('/settings/user'))return 'read';
  return 'edit';
}
function assertAdminRoute(method,path,identity,env) {
  if(!['GET','HEAD','OPTIONS'].includes(method)&&/^\/flow(?:\/|$)/.test(path))throw Object.assign(new Error('Publish the complete graph through versioned Deploy'),{status:403});
  if(method==='POST'&&path==='/flows/state'&&env==='production'&&identity.role!=='admin')throw Object.assign(new Error('Production runtime control requires Admin'),{status:403});
}
function validateDeployment(body,identity) {
  if(!body || !Array.isArray(body.flows) || typeof body.rev!=='string')throw Object.assign(new Error('A v2 graph and current runtime revision are required'),{status:409});
  if(body.flows.length>2000)throw Object.assign(new Error('Graph exceeds 2000 nodes'),{status:400});
  const ids=new Set();
  for(const n of body.flows){
    if(!n || typeof n.id!=='string'||!n.type||ids.has(n.id))throw Object.assign(new Error('Invalid or duplicate node'),{status:400});
    ids.add(n.id);
    if(['exec','watch','tail','rpi-gpio in','rpi-gpio out'].includes(n.type))throw Object.assign(new Error(`Node type ${n.type} is disabled by platform policy`),{status:403});
    if(n.type==='function' && !(identity.allowCode && identity.role==='admin'))throw Object.assign(new Error('Function code requires trusted-code approval and Admin permission'),{status:403});
    if((n.type.startsWith('OpcUa-')||n.type==='modbus-server') && !(identity.allowCode && identity.role==='admin'))throw Object.assign(new Error('OPC UA and industrial server nodes require trusted-code approval and Admin permission'),{status:403});
    if(['file','file in'].includes(n.type)){
      const filename=n.filename;
      if((n.filenameType||'str')!=='str'||typeof filename!=='string'||!filename.startsWith('/data/files/')||filename.includes('\\')||filename.includes('\0')||filename.split('/').includes('..'))throw Object.assign(new Error('File nodes require a fixed path inside /data/files/'),{status:403});
    }
    if(n.type==='function' && Array.isArray(n.libs)&&n.libs.length)throw Object.assign(new Error('Function npm imports are disabled'),{status:403});
  }
  for(const n of body.flows)if(n.wires && (!Array.isArray(n.wires)||n.wires.some(w=>!Array.isArray(w)||w.some(id=>!ids.has(id)))))throw Object.assign(new Error('Wire points to a missing node'),{status:400});
}
module.exports={scope,scopedKey,sign,verify,permission,operation,assertAdminRoute,validateDeployment};
