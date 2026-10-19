import assert from "node:assert/strict"
import test from "node:test"
import { environment, graph, permitted, withoutCredentials } from "../lib/flow/platform.ts"
import security from "../../flow-runtime/security.cjs"
import scada from "../../flow-runtime/nodes/node-red-contrib-scada-system/scada.js"

test("Flow publication roles enforce production boundaries",()=>{
 for(const role of ["viewer","operator"])assert.equal(permitted(role,"deploy","dev"),false)
 assert.equal(permitted("editor","deploy","dev"),true)
 assert.equal(permitted("editor","deploy","production"),false)
 assert.equal(permitted("admin","deploy","production"),true)
 assert.equal(permitted("viewer","edit"),false)
 assert.equal(permitted("operator","operate"),true)
 assert.throws(()=>environment("other"))
})
test("FEFO excludes expired batches and rejects an expired selection",()=>{
 const batches=[{id:"expired",expiresAt:"2025-01-01"},{id:"old",expiresAt:"2027-01-01"},{id:"fresh",expiresAt:"2028-01-01"}]
 const result=scada.fefo({asOf:"2026-10-19",selectedBatch:"expired",batches})
 assert.equal(result.preferredBatch,"old")
 assert.equal(result.violation,true)
 assert.deepEqual(result.expiredBatches.map(batch=>batch.id),["expired"])
 assert.equal(scada.fefo({asOf:"2026-10-19",selectedBatch:"old",batches}).violation,false)
})
test("Node-RED graphs preserve cycles but reject missing wires and duplicate ids",()=>{
 const nodes=[{id:"a",type:"change",wires:[["b"]]},{id:"b",type:"switch",wires:[["a"]]}]
 assert.deepEqual(graph(nodes),nodes)
 assert.throws(()=>graph([...nodes,nodes[0]]))
 assert.throws(()=>graph([{id:"a",type:"inject",wires:[["missing"]]}]))
 assert.equal(withoutCredentials([{id:"s",type:"http request",credentials:{password:"fixture"}}])[0].credentials,undefined)
})
test("Runtime tokens are scoped to a project and environment",()=>{
 const id="11111111-1111-4111-8111-111111111111",secret="test-only-control-secret"
 const key=security.scopedKey(secret,id,"dev"),token=security.sign({id,environment:"dev",role:"editor"},key)
 assert.equal(security.verify(token,key,id,"dev").role,"editor")
 assert.equal(security.verify(token,key,id,"production"),null)
 assert.equal(security.verify(token+"x",key,id,"dev"),null)
})
test("Alternate native Admin API cannot bypass versions or production controls",()=>{
 for(const role of ["viewer","editor","operator","admin"])for(const path of ["/flow","/flow/tab"])
  assert.throws(()=>security.assertAdminRoute("POST",path,{role},"dev"))
 assert.throws(()=>security.assertAdminRoute("POST","/flows/state",{role:"operator"},"production"))
})
test("Untrusted executable nodes are blocked while native Template remains usable",()=>{
 const validate=(node,identity={role:"editor",allowCode:false})=>security.validateDeployment({rev:"current",flows:[{id:"test",...node}]},identity)
 assert.throws(()=>validate({type:"exec"}))
 assert.throws(()=>validate({type:"function",func:"return msg"}))
 assert.throws(()=>validate({type:"OpcUa-Server"}))
 assert.throws(()=>validate({type:"OpcUa-Client"}))
 assert.throws(()=>validate({type:"file",filename:"/data/flows.json",filenameType:"str"}))
 assert.throws(()=>validate({type:"file in",filename:"/data/files/../flows.json",filenameType:"str"}))
 assert.doesNotThrow(()=>validate({type:"file",filename:"/data/files/events.json",filenameType:"str"}))
 assert.equal(security.operation("GET","/hooks/trigger"),"operate")
 assert.doesNotThrow(()=>validate({type:"template",format:"handlebars"}))
 assert.doesNotThrow(()=>validate({type:"function",func:"return msg"},{role:"admin",allowCode:true}))
})
