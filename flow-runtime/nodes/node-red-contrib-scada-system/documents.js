const crypto=require('node:crypto')
let binding
module.exports=function(RED){
  RED.nodes.registerType('scada-wms-document',function(config){
    RED.nodes.createNode(this,config)
    const node=this
    const {project,environment,key,url}=binding||{}
    if(!url || !key || !config.documentType || !config.stage){
      node.status({fill:'red',shape:'ring',text:'Проверьте подключение и этап'})
      return
    }
    const controller=new AbortController()
    const {signal}=controller
    const cursorKey='lastDocumentEvent'
    let timer
    async function poll(){
      try {
        const after=node.context().get(cursorKey)||'0'
        const claims=Buffer.from(JSON.stringify({id:project,environment,role:'operator',service:true,exp:Date.now()+30000})).toString('base64url')
        const token=claims+'.'+crypto.createHmac('sha256',key).update(claims).digest('base64url')
        const res=await fetch(url+'/internal/connector/documents',{method:'POST',
          headers:{'Content-Type':'application/json','x-scada-runtime-token':token},
          body:JSON.stringify({project,environment,after}),redirect:'error',
          signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])})
        if(!res.ok) throw new Error('Документы WMS · HTTP '+res.status)
        const {events}=await res.json()
        let cursor=after
        for(const row of events){
          if(signal.aborted)return
          const p=row.payload
          if(!/^\d+$/.test(row.cursor)|| BigInt(row.cursor)<=BigInt(cursor)||p.schemaVersion!==1)
            throw new Error('Проверьте формат события WMS')
          if(p.event==='document.stage.changed' && p.type?.id===config.documentType &&
              p.stage?.id===config.stage && !p.backwards && p.fromStage!==p.stage.id){
            node.send({topic:p.eventId,payload:p})
          }
          cursor=row.cursor
          node.context().set(cursorKey,cursor)
        }
        node.status({fill:'green',shape:'dot',text:'WMS · '+cursor})
      }catch(err){
        if(!signal.aborted)node.status({fill:'red',shape:'ring',text:err.message})
      }finally{
        if(!signal.aborted)timer=setTimeout(poll,10000)
      }
    }
    node.on('close',()=>{clearTimeout(timer);controller.abort()})
    timer=setTimeout(poll,500)
  })
}
module.exports.configureRuntime=value=>{binding=value}
