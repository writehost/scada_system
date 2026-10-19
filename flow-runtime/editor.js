/* SCADA shell for the unmodified official Node-RED editor and its real comms stream. */
(function(){
 let initialized=false,revision=0,session,logs=[],selected,restoring=false;
 const selectionNodes=()=> (selected?.nodes||[]).map(node=>node.n||node);
 const base=location.pathname.replace(/\/[^/]*$/,'/');
 async function request(url,method='GET',value){const r=await fetch(base+url,{method,credentials:'same-origin',headers:{'Content-Type':'application/json'},body:value===undefined?undefined:JSON.stringify(value)});const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.error||data.message||`Request failed (${r.status})`);return data;}
 const element=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 function button(text,action,primary=false){const b=element('button',text,primary?'primary':'');b.type='button';b.onclick=()=>Promise.resolve().then(action).catch(error=>RED.notify(error.message,{type:'error',timeout:10000}));return b;}
 function dialog(title){const d=element('dialog',undefined,'scada-dialog');d.append(element('h2',title));document.body.append(d);d.addEventListener('close',()=>d.remove());const close=button('Close',()=>d.close());return {d,close,show(){d.showModal();}};}
 function nodeSet(){return RED.nodes.createCompleteNodeSet({credentials:true,includeModuleConfig:true});}
 function replaceDraft(flows){const runtimeRev=RED.nodes.version();restoring=true;RED.nodes.clear();RED.history.clear();RED.nodes.import(flows,{generateIds:false});RED.nodes.version(runtimeRev);RED.nodes.dirty(true);RED.view.redraw(true);restoring=false;}
 async function save(){const result=await request('scada/draft','PUT',{revision,flows:nodeSet()});revision=result.revision;RED.notify('Draft saved in PostgreSQL. Runtime was not changed.',{type:'success',timeout:3000});}
 function showLogs(){
  const box=document.querySelector('.scada-console-rows'),query=document.querySelector('#scada-debug-search').value.toLowerCase();box.replaceChildren();
  const visible=logs.filter(row=>!query||JSON.stringify(row).toLowerCase().includes(query));
  if(!visible.length){box.append(element('div','No runtime events received. Deploy a flow and trigger an Inject or HTTP input.','empty'));return;}
  for(const row of visible.slice(-200).reverse()){
   const item=element('div',undefined,'scada-log '+(row.level==='error'?'error':row.level==='warn'?'warn':''));
   item.append(element('time',new Date(row.time).toLocaleTimeString()),element('span',row.level.toUpperCase()));
   item.append(button(row.name||row.id||'runtime',()=>{if(row.id)RED.view.reveal(row.id,true);}));
   const payload=element('pre',row.text);payload.title='Click to copy the runtime event';payload.onclick=()=>navigator.clipboard.writeText(row.text);item.append(payload);box.append(item);
  }
 }
 function trace(topic,msg){
  const level=msg.level===20||msg.level===10?'error':msg.level===30?'warn':msg.direction||'debug';
  const raw=msg.msg===undefined?msg:msg.msg;
  const text=typeof raw==='string'?raw:JSON.stringify(raw,null,2);
  logs.push({time:msg.timestamp||Date.now(),id:msg.id,name:msg.name,level,text:String(text).slice(0,16000)});if(logs.length>200)logs.shift();showLogs();
  if(msg.id){const n=document.getElementById(msg.id);if(n){n.classList.add('scada-node-flash');setTimeout(()=>n.classList.remove('scada-node-flash'),700);}}
 }
 async function history(){
  const {d,close,show}=dialog('Publication history');d.append(element('p','Versions are scoped to this project and environment. Rollback changes the runtime and records a new publication.'));
  const {versions}=await request('scada/versions');if(!versions.length)d.append(element('p','No deployments yet.'));
  for(const version of versions){const row=element('div',undefined,'row');row.append(element('span',`${version.label} · ${new Date(version.created_at).toLocaleString()}`));row.append(button('Restore draft',async()=>{const result=await request('scada/restore-draft','POST',{version:version.id,revision});revision=result.revision;replaceDraft(result.flows);d.close();}));
   if(session.role==='admin'||(session.role==='editor'&&session.environment!=='production'))row.append(button('Rollback runtime',async()=>{
    const confirm=dialog('Roll back this environment?');confirm.d.append(element('p',`Publish version ${version.id} to ${session.environment}. Other environments will stay unchanged.`));confirm.d.append(button('Confirm rollback',async()=>{const result=await request('scada/rollback','POST',{version:version.id,rev:RED.nodes.version(),scadaRevision:revision});revision=result.draftRevision;confirm.d.close();d.close();location.reload();},true),confirm.close);confirm.show();
   }));d.append(row);
  }d.append(close);show();
 }
 async function library(){
  const {d,close,show}=dialog('Organization block library');d.append(element('p','Reusable Subflows are native Node-RED blocks. Importing creates editable copies; module installation is controlled by platform releases.'));
  const {blocks}=await request('scada/library');for(const block of blocks){const row=element('div',undefined,'row');row.append(element('span',`${block.name} · ${block.category} · v${block.version}`));row.append(button('Add to palette',()=>{RED.nodes.import(block.graph,{generateIds:true});RED.nodes.dirty(true);RED.view.redraw(true);d.close();}));d.append(row);}
  const label=element('label','Block name'),name=element('input');name.placeholder='Reusable block';label.append(name);d.append(label);
  d.append(button('Publish selected Subflow',async()=>{
   const id=selectionNodes().find(n=>n.type?.startsWith('subflow:'))?.type.slice(8)||RED.workspaces.active();
   const all=nodeSet(),root=all.find(n=>n.id===id&&n.type==='subflow');if(!root)throw new Error('Select a Subflow instance or open its tab first.');
   const members=[RED.nodes.subflow(id)];RED.nodes.eachNode(node=>{if(node.z===id)members.push(node);});RED.nodes.eachConfig(node=>{if(node.z===id)members.push(node);});
   const graph=RED.nodes.createExportableNodeSet(members);await request('scada/library','POST',{name:name.value||root.name,category:root.category,description:root.info,flows:graph});RED.notify('Subflow published to the organization library.',{type:'success'});d.close();
  },true),close);show();
 }
 function favorites(){
  const {d,close,show}=dialog('Favorite node types'),list=element('div');
  const saved=RED.settings.get('scadaFavorites',[]);let types=Array.isArray(saved)?saved.filter(type=>typeof type==='string').slice(0,100):[];
  function persist(){RED.settings.set('scadaFavorites',types,true);render();}
  function render(){list.replaceChildren();if(!types.length)list.append(element('p','Select a node on the canvas and add its type to your favorites.'));
   for(const type of types){const row=element('div',undefined,'row');row.append(element('span',type),button('Show in palette',()=>{if(!RED.nodes.getType(type))throw new Error('This type is not installed in this environment.');$('#red-ui-palette-search input').searchBox('value',type);RED.sidebar.show('palette');d.close();}),button('Remove',()=>{types=types.filter(value=>value!==type);persist();}));list.append(row);}
  }
  d.append(element('p','Favorites are stored in your native Node-RED user settings for this project and environment.'),list,button('Favorite selected type',()=>{const node=selectionNodes()[0];if(!node)throw new Error('Select a node on the canvas first.');if(!types.includes(node.type)){types.push(node.type);types=types.slice(-100);persist();}}),close);render();show();
 }
 function testRun(){const {d,close,show}=dialog('Inject a test message');d.append(element('p','Select an Inject node. The payload will enter the deployed Node-RED flow in this environment. Industrial traffic is blocked by the isolated runtime network.'));
  const label=element('label','JSON payload'),input=element('textarea');input.value='{"valid":true,"value":42}';label.append(input);d.append(label);
  d.append(button('Send to selected Inject',async()=>{const node=selectionNodes()[0];if(!node||node.type!=='inject')throw new Error('Select an Inject node on the canvas first.');const payload=JSON.parse(input.value);await request('inject/'+node.id,'POST',{__user_inject_props__:[{p:'payload',v:JSON.stringify(payload),vt:'json'}]});d.close();},true),close);show();
 }
 function inspector(){
  const content=element('section',undefined,'scada-inspector'),tabs=element('nav'),body=element('div');let mode='Properties',current;
  async function render(){
   const node=selectionNodes()[0];current=node?.id;body.replaceChildren();
   if(!node){body.append(element('p','Select a node to inspect its configuration and real runtime messages.'));return;}
   body.append(element('h3',node.name||(node.type.startsWith('subflow:')?RED.nodes.subflow(node.type.slice(8))?.name:node.type)||node.type),element('code',node.id));
   if(mode==='Properties'){
    body.append(element('p','Use the native node form to edit parameters, credentials and output rules.'),button('Edit properties',()=>RED.editor.edit(node)));
    const exported=RED.nodes.convertNode(node,{credentials:false});body.append(element('pre',JSON.stringify(exported,null,2)));
   }else if(mode==='Docs')body.append(button('Open node documentation',()=>RED.sidebar.show('help')));
   else{
    const snapshot=await request('scada/node/'+node.id);if(current!==node.id)return;
    body.append(element('pre',snapshot[mode.toLowerCase()]?JSON.stringify(snapshot[mode.toLowerCase()],null,2):'No message observed for this node since runtime startup.'));
   }
  }
  for(const tab of ['Properties','Input','Output','Docs'])tabs.append(button(tab,()=>{mode=tab;return render();}));
  content.append(tabs,body);RED.sidebar.addTab({id:'scada-properties',label:'Properties',name:'SCADA Properties',iconClass:'fa fa-sliders',content:$(content),enableOnEdit:true,pinned:true});
  RED.events.on('view:selection-changed',value=>{selected=value;render().catch(error=>RED.notify(error.message,{type:'error'}));});
  RED.comms.subscribe('scada/trace',(_topic,message)=>{if(message.id===current&&['Input','Output'].includes(mode))render().catch(()=>{});});
  render();RED.sidebar.show('scada-properties');
 }
 async function initialise(){
  if(initialized)return;initialized=true;
  try{
   session=await request('scada/session');const draft=await request('scada/draft');revision=draft.revision;
   document.body.classList.toggle('scada-code-locked',!session.allowCode);
   const toolbar=element('nav',undefined,'scada-toolbar');toolbar.setAttribute('aria-label','SCADA Flow controls');
   const projects=element('a','Projects');projects.href='/flow/projects';toolbar.append(projects);
   for(const env of ['dev','staging','production']){const link=element('a',env==='production'?'Production':env==='staging'?'Staging':'Dev',env===session.environment?'active':'');link.href=`/flow/editor/${session.project}/${env}/`;toolbar.append(link);}
   toolbar.append(button('New flow',()=>RED.actions.invoke('core:add-flow')),button('Создать блок',()=>{const action=selected?.nodes?.length?'core:convert-to-subflow':'core:create-subflow';RED.actions.invoke(action);}),button('Library',library),button('Favorites',favorites),button('Save draft',save,true),button('History',history),button('Test input',testRun));
   toolbar.append(button('Fit',()=>RED.actions.invoke('core:zoom-fit')),button('Minimap',()=>RED.actions.invoke('core:toggle-navigator')));
   const state=element('span','Node-RED '+session.version,'scada-runtime-state');toolbar.append(state);document.body.append(toolbar);
   const consoleBox=element('section',undefined,'scada-console');consoleBox.setAttribute('aria-label','Debug Console');const head=element('header');head.append(element('strong','Debug Console'));
   const search=element('input');search.id='scada-debug-search';search.placeholder='Search real runtime messages';search.setAttribute('aria-label','Search Debug Console');search.oninput=showLogs;
   head.append(search,button('Clear',()=>{logs=[];showLogs();}),button('Native Debug',()=>RED.sidebar.show('debug')),element('small','Live WebSocket · 200 events maximum'));
   consoleBox.append(head,element('div',undefined,'scada-console-rows'));document.body.append(consoleBox);showLogs();
   RED.comms.subscribe('debug',trace);RED.comms.subscribe('scada/trace',trace);RED.events.on('view:selection-changed',value=>{selected=value;});
   RED.events.on('runtime-state',value=>{state.textContent=`${session.environment} · ${value.state||'runtime event'}`;});
   $.ajaxPrefilter(function(options){if(options.type==='POST'&&/(^|\/)flows$/.test(options.url)&&options.data){try{const payload=JSON.parse(options.data);payload.scadaRevision=revision;options.data=JSON.stringify(payload);}catch{}}});
   $(document).ajaxSuccess(function(_e,_xhr,settings,data){if(settings.type==='POST'&&/(^|\/)flows$/.test(settings.url)&&data&&Number.isInteger(data.draftRevision))revision=data.draftRevision;});
   if(draft.revision>0&&draft.flows.length){const runtimeGraph=JSON.stringify(RED.nodes.createCompleteNodeSet({credentials:false}));if(runtimeGraph!==JSON.stringify(draft.flows)){replaceDraft(draft.flows);RED.notify('Saved draft restored. Deploy when ready; the running version has not changed.',{type:'info',timeout:6000});}}
   const template=new URL(location.href).searchParams.get('template');if(template){const response=await fetch('/flow-templates/'+encodeURIComponent(template)+'.json');if(!response.ok)throw new Error('Template not found');RED.nodes.import(await response.json(),{generateIds:true});RED.nodes.dirty(true);RED.view.redraw(true);await save();window.history.replaceState(null,'',location.pathname);}
   window.addEventListener('beforeunload',event=>{if(!restoring&&RED.nodes.dirty()){event.preventDefault();event.returnValue='Save your draft before leaving.';}});
   inspector();
  }catch(error){RED.notify('SCADA Flow: '+error.message,{type:'error',fixed:true});}
 }
 function attach(){if(!window.RED||!RED.events){setTimeout(attach,50);return;}RED.events.on('flows:loaded',initialise);}
 attach();
})();
