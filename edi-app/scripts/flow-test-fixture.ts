// Creates data only in the explicitly provisioned sf_test_* database.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { poolFromUrl } from "../lib/db.ts"
import { hashPassword } from "../lib/auth/identity.ts"
import { ensureEdiSchema } from "../lib/edi/schema.ts"
import { seedReference } from "../lib/edi/seed.ts"
import { actorFromSession } from "../lib/edi/actor.ts"
import { createProject } from "../lib/flow/platform.ts"
const configFile=join(process.env.TEMP!,"scada-edi-ops","flow-test-access.json")
const config=JSON.parse(readFileSync(configFile,"utf8"))
if(!/^sf_test_[0-9a-f]{8}$/.test(config.database))throw new Error("Refusing non-test database")
const pool=poolFromUrl(`postgres://${config.user}:${config.password}@127.0.0.1:${config.port}/${config.database}?sslmode=disable`,2),client=await pool.connect()
try {
 await client.query(readFileSync(new URL("./fixtures/wms-schema.sql",import.meta.url),"utf8"))
 await ensureEdiSchema(client);await seedReference(client)
 const sites=[]
 for(const [code,name] of [["flow-test","SCADA Flow test organization"],["flow-other","Other organization"]])sites.push((await client.query("INSERT INTO wms_sites(site_code,name) VALUES($1,$2) RETURNING site_id",[code,name])).rows[0].site_id)
 const passwordHash=await hashPassword(config.adminPassword),users:Record<string,string>={}
 for(const name of ["admin","editor","operator","viewer","outsider"]){
  const site=name==="outsider"?sites[1]:sites[0]
  const id=(await client.query("INSERT INTO wms_users(site_id,login,display_name,password_hash) VALUES($1,$2,$3,$4) RETURNING user_id::text",[site,"flow-"+name,"Flow fixture "+name,passwordHash])).rows[0].user_id
  users[name]=id;await client.query("INSERT INTO edi_user_roles(site_id,user_id,role_code) VALUES($1,$2,$3)",[site,id,name==="admin"||name==="outsider"?"edi_admin":"edi_viewer"])
 }
 const actor=await actorFromSession(client,{userId:users.admin,siteId:sites[0],siteCode:"flow-test",login:"flow-admin",fio:"Flow fixture admin",via:"password",iat:Date.now(),exp:Date.now()+3600000,orgs:[{userId:users.admin,siteId:sites[0],siteCode:"flow-test",name:"SCADA Flow test organization"}]})
 const project=await createProject(client,actor,{name:"Real Node-RED acceptance tests",description:"Isolated fixture database, trusted local test runtimes; no production devices."})
 for(const role of ["editor","operator","viewer"])await client.query("INSERT INTO flow_members(project_id,user_id,role) VALUES($1,$2,$3)",[project.id,users[role],role])
 const second=await createProject(client,actor,{name:"Reusable blocks verification"})
 writeFileSync(configFile,JSON.stringify({...config,users,project:project.id,secondProject:second.id,siteId:sites[0]}))
 console.log("Isolated Flow fixture ready; projects:",project.id,second.id)
} finally {client.release();await pool.end()}
