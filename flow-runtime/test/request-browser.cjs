const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');

const {sign}=require('../security.cjs');
const project='11111111-1111-4111-8111-111111111111',environment='dev',key=require('node:crypto').randomUUID();
const port=Number(process.env.FLOW_TEST_PORT||3258),root=`http://127.0.0.1:${port}`,base=`/flow/editor/${project}/dev/`;
const data=fs.mkdtempSync(path.join(os.tmpdir(),'scada-node-red-e2e-'));
let child,output='';
function claims(extra={}){return {id:project,environment,userId:'fixture-admin',role:'admin',allowCode:true,...extra};}
async function start(){
 child=spawn(process.execPath,[path.join(__dirname,'../server.cjs')],{env:{...process.env,FLOW_CONNECTOR_URL:'',FLOW_PROJECT_ID:project,FLOW_ENVIRONMENT:environment,FLOW_RUNTIME_KEY:key,FLOW_DATA_DIR:data,FLOW_BIND:'127.0.0.1',PORT:String(port)},stdio:['ignore','pipe','pipe']});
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

;(async()=>{
 let gateway
 const browser=await chromium.launch()
 try{
  await start()
  const graph=require('./document-graph.json')
  const mapper=graph.find(n=>n.type==='scada-request-builder')
  await deploy(graph)
  const page=await browser.newPage({viewport:{width:1440,height:900}})
  page.setDefaultTimeout(10000)
  const token=sign(claims(),key)
  const proxy=require('http-proxy').createProxyServer({target:root,headers:{'x-scada-runtime-token':token},changeOrigin:true})
  gateway=require('node:http').createServer((req,res)=>proxy.web(req,res))
  gateway.on('upgrade',(req,socket,head)=>proxy.ws(req,socket,head))
  gateway.listen(0,'127.0.0.1')
  await once(gateway,'listening')
  const address='http://127.0.0.1:'+gateway.address().port
  await page.route('**/*',r=>new URL(r.request().url()).origin===address?r.continue():r.abort())
  page.on('pageerror',e=>console.log(e.message.slice(0,120)))
  page.on('response',r=>{if(r.url().includes('mapping-')) console.log(r.status(),r.url())})
  await page.route('**/scada/http-profiles',r=>r.fulfill({json:[{id:'sales',method:'POST',url:'https://example.invalid/sales',auth:'basic',headers:['X-Office'],retry:true}]}))
  await page.goto(address+base,{waitUntil:"domcontentloaded"})
  await page.waitForFunction(id=>window.RED?.nodes?.node?.(id)?.type==='scada-request-builder',mapper.id)
  const edit=()=>page.evaluate(id=>RED.editor.edit(RED.nodes.node(id)),mapper.id)
  await edit()
  await page.locator('#scada-open-builder').click()
  const dialog=page.getByRole('dialog',{name:'Конструктор запроса'})
  const result=dialog.locator('pre')
  await result.waitFor()
  assert.equal(JSON.parse(await result.textContent()).Товары[1].Количество,2.5)
  if(process.env.MAPPING_SCREENSHOT)await page.screenshot({path:process.env.MAPPING_SCREENSHOT})
  await dialog.getByText('Вставить JSON').click()
  await dialog.locator('textarea').fill('{"Ref":"demo","Rows":[{"Код":"","Количество":0}]}')
  await dialog.getByText('Заменить структуру').click()
  const apply=dialog.getByText('Применить схему')
  assert.ok(await apply.isDisabled())
  await dialog.locator('.source[title="documentNo"]').dragTo(dialog.getByLabel('Источник Ref'))
  assert.equal(JSON.parse(await result.textContent()).Ref,"РЛ-00123")
  await apply.click()
  await page.locator('#node-dialog-ok').click()
  await page.waitForFunction(id=>RED.nodes.node(id).mapping.includes('"Ref"'),mapper.id)
  await page.locator('#scada-open-builder').waitFor({state:'detached'})
  await edit()
  await page.locator('#scada-open-builder').click()
  await result.waitFor()
  assert.equal(JSON.parse(await result.textContent()).Rows[1].Код,'000072')
  await dialog.getByText('Отмена').click()
  await page.locator('#node-dialog-ok').click()
  await page.locator('#scada-open-builder').waitFor({state:'detached'})
  const http=graph.find(n=>n.type==='scada-http')
  await page.evaluate(id=>RED.editor.edit(RED.nodes.node(id)),http.id)
  await page.locator('#node-input-profile').selectOption('sales')
  assert.equal(await page.locator('#node-input-live').isChecked(),false)
  await page.locator('#scada-http-headers input').fill('Central')
  await page.locator('#node-input-live').check()
  await page.locator('#node-dialog-ok').click()
  await page.waitForFunction(id=>RED.nodes.node(id).live===true && RED.nodes.node(id).extra.includes('Central'),http.id)
  console.log('OK native editor import, drag, validation, apply, reopen')
 }finally{await browser.close();gateway?.close();await stop()}
})().catch(err=>{console.error(err);process.exitCode=1})
