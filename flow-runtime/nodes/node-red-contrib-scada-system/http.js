const crypto=require('node:crypto')
let binding
module.exports=function(RED){
  RED.nodes.registerType('scada-http',function(config){
    RED.nodes.createNode(this,config)
    const node=this
    const shutdown=new AbortController()
    node.on('close',()=>shutdown.abort())
    node.on('input',async(msg,send,done)=>{
      const preview=config.live!==true || msg.scadaDemo===true
      try{
        delete msg.httpError
        delete msg.statusCode
        if(preview){
          node.status({fill:'grey',shape:'ring',text:'Без отправки'})
          msg.httpResult={preview:true,profile:config.profile}
          send([msg,null])
          return
        }
        const {project,environment,key,url}=binding||{}
        if(!url||!key||!config.profile)throw Error('Нет подключения к шлюзу или профиля')
        const claims=Buffer.from(JSON.stringify({id:project,environment,role:'operator',service:true,purpose:'http',exp:Date.now()+30000})).toString('base64url')
        const token=claims+'.'+crypto.createHmac('sha256',key).update(claims).digest('base64url')
        const res=await fetch(url+'/internal/connector/http',{method:'POST',redirect:'error',
          signal:AbortSignal.any([shutdown.signal,AbortSignal.timeout(130000)]),
          headers:{'Content-Type':'application/json','x-scada-runtime-token':token},
          body:JSON.stringify({project,environment,profile:config.profile,headers:JSON.parse(config.extra||'{}'),
            payload:msg.payload,eventId:msg.topic,timeout:Number(config.timeout),retries:Number(config.retries)})})
        if(!res.ok)throw Error('Шлюз HTTP '+res.status)
        const result=await res.json()
        msg.statusCode=result.status
        msg.httpResult={preview:false,attempt:result.attempt,upstream:result.upstream}
        msg.payload=result.data??null
        if(!(result.status>=200&&result.status<300))throw Error(result.error||'HTTP '+result.status)
        if(config.successField && (!Object.hasOwn(result.data??{},config.successField) ||
          String(result.data[config.successField])!==config.successValue))throw Error('Ответ не соответствует условию успеха')
        node.status({fill:'green',shape:'dot',text:'HTTP '+result.status})
        send([msg,null])
      }catch(e){
        if(!shutdown.signal.aborted){
          msg.httpError=e.message
          node.status({fill:'red',shape:'ring',text:'Ошибка HTTP'})
          send([null,msg])
        }
      }finally{done()}
    })
  })
}
module.exports.configureRuntime=value=>{binding=value}
