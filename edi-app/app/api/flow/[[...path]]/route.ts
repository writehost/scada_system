import { randomUUID, timingSafeEqual } from "node:crypto"
import { route, jsonBody } from "@/lib/http.ts"
import { HttpError } from "@/lib/db.ts"
import { access, audit, createProject, environment, graph, permitted, recordDeployment, saveDraft, withoutCredentials } from "@/lib/flow/platform.ts"
import { ensureFlowSchema } from "@/lib/flow/platform-schema.ts"
import { WmsClient } from "@/lib/edi/integrations/wms.ts"
import { resolveIntegration } from "@/lib/edi/integrations/config.ts"
import { decryptSecret } from "@/lib/edi/secrets.ts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const handler = route(async ({ client, actor, req }) => {
  await ensureFlowSchema(client)
  const url = new URL(req.url), parts = url.pathname.slice("/api/flow".length).split("/").filter(Boolean)
  const method = req.method, env = environment(url.searchParams.get("env") || "dev")
  if (parts[0] === "projects" && parts.length === 1) {
    if (method === "POST") return createProject(client, actor, await jsonBody(req))
    if (method === "GET") {
      const result = await client.query(`SELECT p.id,p.name,p.description,p.site_name,p.created_at,
        COALESCE(m.role, CASE WHEN $3 THEN 'admin' END) AS role
        FROM flow_projects p LEFT JOIN flow_members m ON m.project_id=p.id AND m.user_id=$2::bigint
        WHERE p.site_id=$1 AND p.deleted_at IS NULL AND (m.role IS NOT NULL OR $3) ORDER BY p.created_at DESC`, [actor.siteId, actor.userId, actor.roles.includes("edi_admin")])
      if (url.pathname === "/api/flow/projects" && url.searchParams.get("picker") === "wms") {
        return Response.json({ projects: result.rows.map(({id,name}) => ({id,name})) }, { headers: {
          "Access-Control-Allow-Origin": "https://wms.scadasystem.io",
          "Access-Control-Allow-Credentials": "true", "Cache-Control": "private, no-store",
        } })
      }
      return { projects: result.rows, organization: actor.orgName, canCreate: actor.roles.includes("edi_admin"), userId: actor.userId }
    }
  }
  if (parts[0] === "blocks") {
    if (method === "GET") return { blocks: (await client.query("SELECT id,name,category,description,graph,version,updated_at FROM flow_blocks WHERE site_id=$1 ORDER BY name,version DESC", [actor.siteId])).rows }
    if (method !== "POST") throw new HttpError(405, "Unsupported library operation")
    const input = await jsonBody<{ projectId: string; name: string; category?: string; description?: string; flows: unknown }>(req)
    await access(client, actor, input.projectId, env, "edit")
    const nodes = withoutCredentials(graph(input.flows))
    if (!nodes.some(n => n.type === "subflow")) throw new HttpError(400, "Select a Subflow to publish to the library")
    if (!input.name?.trim()) throw new HttpError(400, "Block name is required")
    const id = randomUUID()
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`flow-block:${actor.siteId}:${input.name.slice(0,120)}`])
    const version = Number((await client.query("SELECT COALESCE(max(version),0)+1 AS version FROM flow_blocks WHERE site_id=$1 AND name=$2", [actor.siteId,input.name.slice(0,120)])).rows[0].version)
    await client.query("INSERT INTO flow_blocks(id,site_id,name,category,description,graph,created_by,version) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::bigint,$8)", [id, actor.siteId, input.name.slice(0,120), input.category?.slice(0,80) || "SCADA custom", input.description?.slice(0,2000) || "", JSON.stringify(nodes), actor.userId,version])
    await audit(client, actor, input.projectId, env, "block.publish", { id, name: input.name })
    return { id, version }
  }
  if (parts[0] !== "projects" || !parts[1]) throw new HttpError(404, "Unknown Flow endpoint")
  const id = parts[1], action = parts[2] || "project"
  const project = await access(client, actor, id, env)
  if (action === "access" && method === "GET") return { id, name: project.name, role: project.role, siteId: actor.siteId, userId: actor.userId, environment: env, allowCode: project.allow_code && project.role === "admin", expiresAt: Date.now() + 60000 }
  if (action === "project") {
    if (method === "GET") return { ...project, draft: undefined }
    await access(client, actor, id, env, "admin")
    if (method === "DELETE") { await client.query("UPDATE flow_projects SET deleted_at=now() WHERE id=$1", [id]); await audit(client, actor, id, env, "project.delete"); return { ok: true } }
    const input = await jsonBody<{ name?: string; description?: string; siteName?: string; allowCode?: boolean; allowWms?: boolean }>(req)
    if (typeof input.allowCode === "boolean") await client.query("UPDATE flow_environments SET allow_code=$3 WHERE project_id=$1 AND environment=$2", [id, env, input.allowCode])
    if (typeof input.allowWms === "boolean") await client.query("UPDATE flow_environments SET allow_wms=$3,wms_granted_by=$4::bigint WHERE project_id=$1 AND environment=$2", [id,env,input.allowWms,actor.userId])
    if (input.name?.trim()) await client.query("UPDATE flow_projects SET name=$2,description=$3,site_name=$4 WHERE id=$1", [id, input.name.slice(0,120), input.description?.slice(0,1000) || project.description, input.siteName?.slice(0,120) || project.site_name])
    await audit(client, actor, id, env, "project.update", { allowCode: input.allowCode, allowWms: input.allowWms, name: input.name })
    return { ok: true }
  }
  if (action === "draft") {
    if (method === "GET") return { flows: project.draft, revision: project.revision }
    return saveDraft(client, actor, id, env, await jsonBody(req))
  }
  if (action === "draft-secrets" && method === "GET") {
    await access(client,actor,id,env,"deploy")
    const supplied=Buffer.from(req.headers.get("x-flow-control")||""),expected=Buffer.from(process.env.FLOW_CONTROL_SECRET||"")
    if(expected.length<32||supplied.length!==expected.length||!timingSafeEqual(supplied,expected))throw new HttpError(403,"Gateway attestation required")
    const result=await client.query("SELECT draft_credentials_enc,revision FROM flow_environments WHERE project_id=$1 AND environment=$2",[id,env])
    return {credentials:result.rows[0].draft_credentials_enc?JSON.parse(decryptSecret(result.rows[0].draft_credentials_enc)):{},revision:result.rows[0].revision}
  }
  if (action === "versions") {
    if (method === "GET") return { versions: (await client.query("SELECT id,label,runtime_rev,created_at,created_by FROM flow_versions WHERE project_id=$1 AND environment=$2 ORDER BY created_at DESC LIMIT 100", [id,env])).rows }
    await access(client, actor, id, env, "deploy")
    // Only the trusted runtime gateway may record successful runtime publications.
    const supplied = Buffer.from(req.headers.get("x-flow-control") || ""), expected = Buffer.from(process.env.FLOW_CONTROL_SECRET || "")
    if (expected.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new HttpError(403, "Gateway attestation required")
    return recordDeployment(client, actor, id, env, await jsonBody(req))
  }
  if (action === "version" && method === "GET") {
    await access(client, actor, id, env, "deploy")
    const supplied = Buffer.from(req.headers.get("x-flow-control") || ""), expected = Buffer.from(process.env.FLOW_CONTROL_SECRET || "")
    if (expected.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new HttpError(403, "Gateway attestation required")
    const result = await client.query("SELECT graph,credentials_enc FROM flow_versions WHERE id=$1 AND project_id=$2 AND environment=$3", [url.searchParams.get("version"), id, env])
    if (!result.rows[0]) throw new HttpError(404, "Version not found")
    return { graph: result.rows[0].graph, credentials: result.rows[0].credentials_enc ? JSON.parse(decryptSecret(result.rows[0].credentials_enc)) : {} }
  }
  if (action === "restore" && method === "POST") {
    await access(client, actor, id, env, "edit")
    const input = await jsonBody<{ version: string; revision: number }>(req)
    const result = await client.query("SELECT graph FROM flow_versions WHERE id=$1 AND project_id=$2 AND environment=$3", [input.version, id, env])
    if (!result.rows[0]) throw new HttpError(404, "Version not found")
    return saveDraft(client, actor, id, env, { flows: result.rows[0].graph, revision: input.revision })
  }
  if (action === "audit" && method === "GET") return { events: (await client.query("SELECT id,environment,user_id,action,detail,created_at FROM flow_audit WHERE site_id=$1 AND project_id=$2 ORDER BY id DESC LIMIT 200", [actor.siteId,id])).rows }
  if (action === "members") {
    await access(client, actor, id, env, "admin")
    if (method === "GET") return { members: (await client.query("SELECT m.user_id,m.role,u.login,u.display_name FROM flow_members m JOIN wms_users u ON u.user_id=m.user_id WHERE m.project_id=$1", [id])).rows }
    const input = await jsonBody<{ userId: string; role: string }>(req)
    if (!["viewer","editor","operator","admin"].includes(input.role)) throw new HttpError(400, "Invalid role")
    const member = await client.query("SELECT user_id FROM wms_users WHERE user_id=$1::bigint AND site_id=$2 AND is_active", [input.userId,actor.siteId])
    if (!member.rows.length) throw new HttpError(404, "User not found in this organization")
    if (input.userId === actor.userId && input.role !== "admin") throw new HttpError(400, "An administrator cannot remove their own authority")
    await client.query("INSERT INTO flow_members(project_id,user_id,role) VALUES($1,$2::bigint,$3) ON CONFLICT(project_id,user_id) DO UPDATE SET role=EXCLUDED.role", [id,input.userId,input.role])
    await audit(client, actor, id, env, "member.set", input)
    return { ok: true }
  }
  if (action === "wms-lookup" && method === "POST") {
    if (!permitted(project.role, "operate", env)) throw new HttpError(403, "Operator permission required")
    if (!project.allow_wms) throw new HttpError(503, "WMS binding is disabled for this environment")
    const input = await jsonBody<{ gtin: string }>(req), integration = await resolveIntegration(client, actor.siteId, "wms")
    if (!integration?.enabled || !integration.secret || !integration.config.baseUrl) throw new HttpError(503, "Verified WMS integration is not configured")
    const item = await new WmsClient({ baseUrl: String(integration.config.baseUrl), token: integration.secret, siteCode: actor.siteCode }).findByGtin(input.gtin)
    await audit(client,actor,id,env,"wms.lookup", { found: !!item })
    return { item }
  }
  throw new HttpError(404, "Unknown Flow operation")
}, { tx: true })
export { handler as GET, handler as POST, handler as PUT, handler as DELETE }
