import { timingSafeEqual } from "node:crypto"
import { errorResponse, jsonBody, prepare } from "@/lib/http.ts"
import { HttpError, withTx } from "@/lib/db.ts"
import { environment, uuid } from "@/lib/flow/platform.ts"
import { ensureFlowSchema } from "@/lib/flow/platform-schema.ts"
import { resolveIntegration } from "@/lib/edi/integrations/config.ts"
import { WmsClient } from "@/lib/edi/integrations/wms.ts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export async function POST(req: Request) {
  try {
    const expected=Buffer.from(process.env.FLOW_CONTROL_SECRET||""),supplied=Buffer.from((req.headers.get("authorization")||"").replace(/^Bearer /,""))
    if(expected.length<32||supplied.length!==expected.length||!timingSafeEqual(expected,supplied))throw new HttpError(401,"Runtime service authentication required")
    const input=await jsonBody<{project:string;environment:string;gtin:string}>(req)
    uuid(input.project);environment(input.environment)
    if(!/^\d{14}$/.test(input.gtin))throw new HttpError(400,"A 14-digit GTIN is required")
    return Response.json(await withTx(async client=>{
      await prepare(client);await ensureFlowSchema(client)
      const result=await client.query(`SELECT p.site_id,s.site_code,e.wms_granted_by FROM flow_projects p
        JOIN flow_environments e ON e.project_id=p.id AND e.environment=$2
        JOIN wms_sites s ON s.site_id=p.site_id AND s.is_active
        JOIN wms_users u ON u.user_id=e.wms_granted_by AND u.site_id=p.site_id AND u.is_active
        WHERE p.id=$1 AND p.deleted_at IS NULL AND e.allow_wms`,[input.project,input.environment])
      const binding=result.rows[0];if(!binding)throw new HttpError(403,"WMS connector is not approved for this environment")
      const integration=await resolveIntegration(client,binding.site_id,"wms")
      if(!integration?.enabled||!integration.secret||!integration.config.baseUrl)throw new HttpError(503,"WMS integration is not configured")
      const item=await new WmsClient({baseUrl:String(integration.config.baseUrl),token:integration.secret,siteCode:binding.site_code}).findByGtin(input.gtin)
      await client.query("INSERT INTO flow_audit(site_id,project_id,environment,user_id,action,detail) VALUES($1,$2,$3,$4,'connector.wms.lookup',$5::jsonb)",[binding.site_id,input.project,input.environment,binding.wms_granted_by,JSON.stringify({gtin:input.gtin,found:!!item})])
      return {item}
    }))
  } catch(error) { return errorResponse(error) }
}
