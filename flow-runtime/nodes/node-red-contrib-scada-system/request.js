const path=require('node:path')
const engine=import('./mapping-core.mjs')
module.exports=function(RED){
  for(const name of ['mapping-core.mjs','mapping-editor.mjs','mapping.css']){
    RED.httpAdmin.get('/scada/'+name,RED.auth.needsPermission('flows.read'),(_req,res)=>{
      res.setHeader('Cache-Control','no-store')
      res.type(name.endsWith('.mjs')?'application/javascript':'text/css')
      res.sendFile(path.join(__dirname,name))
    })
  }
  RED.nodes.registerType('scada-request-builder',function(config){
    RED.nodes.createNode(this,config)
    const node=this
    node.on('input',async(msg,send,done)=>{
      try{
        const {initial,mapDocument}=await engine
        const spec=config.mapping?JSON.parse(config.mapping):initial()
        msg.payload=mapDocument(spec,msg.payload)
        delete msg.mappingError
        node.status({fill:'green',shape:'dot',text:'JSON готов'})
        send([msg,null])
      }catch(err){
        node.status({fill:'red',shape:'ring',text:'Проверьте поля'})
        msg.mappingError=err.message
        send([null,msg])
      }
      done()
    })
  })
}
