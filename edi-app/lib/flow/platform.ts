import { randomUUID } from "node:crypto"
import type { PoolClient } from "pg"
import type { Actor } from "../edi/actor.ts"
import { HttpError } from "../db.ts"
import { decryptSecret, encryptSecret } from "../edi/secrets.ts"
import { ensureFlowSchema } from "./platform-schema.ts"

export type FlowRole = "viewer" | "editor" | "operator" | "admin"
export const ENVIRONMENTS = ["dev", "staging", "production"] as const
export type Environment = typeof ENVIRONMENTS[number]
export type NRNode = { id: string; type: string; wires?: string[][]; [key: string]: unknown }
export function environment(value: unknown): Environment {
  if (!ENVIRONMENTS.includes(value as Environment)) throw new HttpError(400, "Unknown environment")
  return value as Environment
}
export function uuid(value: string): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new HttpError(400, "Invalid project ID")
  return value
}
export function permitted(role: FlowRole, operation: "read" | "edit" | "operate" | "deploy" | "admin", env: Environment = "dev") {
  if (role === "admin") return true
  if (operation === "read") return true
  if (operation === "edit") return role === "editor"
  if (operation === "operate") return role === "editor" || role === "operator"
  return operation === "deploy" && env !== "production" && role === "editor"
}
export async function access(client: PoolClient, actor: Actor, id: string, env: Environment, operation: Parameters<typeof permitted>[1] = "read") {
  uuid(id); await ensureFlowSchema(client)
  const r = await client.query(`SELECT p.*, m.role, e.revision, e.draft, e.allow_code, e.allow_wms, e.deployed_version
    FROM flow_projects p JOIN flow_environments e ON e.project_id=p.id AND e.environment=$3
    LEFT JOIN flow_members m ON m.project_id=p.id AND m.user_id=$2::bigint
    WHERE p.id=$1::uuid AND p.site_id=$4 AND p.deleted_at IS NULL`, [id, actor.userId, env, actor.siteId])
  const row = r.rows[0]
  if (!row) throw new HttpError(404, "Project not found")
  // Explicit SCADA ID EDI admin is the bootstrap organization administrator; WMS roles never grant Flow authority.
  const role: FlowRole | null = row.role || (actor.roles.includes("edi_admin") ? "admin" : null)
  if (!role || !permitted(role, operation, env)) throw new HttpError(403, "Flow permission denied", "flow_forbidden")
  return { ...row, role, environment: env }
}
export function graph(value: unknown): NRNode[] {
  if (!Array.isArray(value) || value.length > 2000) throw new HttpError(400, "Expected a Node-RED graph with at most 2000 nodes")
  const ids = new Set<string>()
  for (const n of value) {
    if (!n || typeof n !== "object" || typeof n.id !== "string" || typeof n.type !== "string" || !/^[\w.-]{1,100}$/.test(n.id) || ids.has(n.id)) throw new HttpError(400, "Invalid or duplicate node")
    ids.add(n.id)
  }
  for (const n of value) if (n.wires !== undefined && (!Array.isArray(n.wires) || n.wires.some((out: unknown) => !Array.isArray(out) || out.some(id => typeof id !== "string" || !ids.has(id))))) throw new HttpError(400, "Invalid wire endpoint")
  return value
}
export function withoutCredentials(nodes: NRNode[]) {
  return nodes.map(({ credentials: _credentials, ...node }) => node)
}
export async function audit(client: PoolClient, actor: Actor, project: string, env: string, action: string, detail: unknown = {}) {
  await client.query("INSERT INTO flow_audit(site_id,project_id,environment,user_id,action,detail) VALUES($1,$2::uuid,$3,$4::bigint,$5,$6::jsonb)", [actor.siteId, project, env, actor.userId, action, JSON.stringify(detail)])
}
export async function createProject(client: PoolClient, actor: Actor, input: { name?: string; description?: string; siteName?: string }) {
  await ensureFlowSchema(client)
  if (!actor.roles.includes("edi_admin")) throw new HttpError(403, "Only an organization administrator can create projects")
  const name = input.name?.trim().slice(0, 120)
  if (!name) throw new HttpError(400, "Project name is required")
  const id = randomUUID()
  await client.query("INSERT INTO flow_projects(id,site_id,name,description,site_name,created_by) VALUES($1,$2,$3,$4,$5,$6::bigint)", [id, actor.siteId, name, input.description?.slice(0, 1000) || "", input.siteName?.slice(0, 120) || "Main site", actor.userId])
  await client.query("INSERT INTO flow_members(project_id,user_id,role) VALUES($1,$2::bigint,'admin')", [id, actor.userId])
  for (const env of ENVIRONMENTS) await client.query("INSERT INTO flow_environments(project_id,environment) VALUES($1,$2)", [id, env])
  await audit(client, actor, id, "dev", "project.create", { name })
  return { id, name }
}
export async function saveDraft(client: PoolClient, actor: Actor, id: string, env: Environment, input: { revision: number; flows: unknown }) {
  await access(client, actor, id, env, "edit")
  const nodes = graph(input.flows), flows = withoutCredentials(nodes)
  const existing = await client.query("SELECT draft_credentials_enc FROM flow_environments WHERE project_id=$1 AND environment=$2 FOR UPDATE", [id,env])
  const secrets: Record<string, unknown> = existing.rows[0]?.draft_credentials_enc ? JSON.parse(decryptSecret(existing.rows[0].draft_credentials_enc)) : {}
  for (const id of Object.keys(secrets)) if (!nodes.some(n => n.id === id)) delete secrets[id]
  for (const node of nodes) if (node.credentials && typeof node.credentials === "object") secrets[node.id] = { ...(secrets[node.id] as object || {}), ...node.credentials as object }
  const result = await client.query("UPDATE flow_environments SET draft=$3::jsonb, revision=revision+1, draft_credentials_enc=$5, updated_at=now() WHERE project_id=$1 AND environment=$2 AND revision=$4 RETURNING revision", [id, env, JSON.stringify(flows), input.revision, encryptSecret(JSON.stringify(secrets))])
  if (!result.rows.length) throw new HttpError(409, "Draft was changed by another editor. Reload before saving.", "revision_conflict")
  await audit(client, actor, id, env, "draft.save", { revision: result.rows[0].revision })
  return { flows, revision: result.rows[0].revision }
}
export async function recordDeployment(client: PoolClient, actor: Actor, id: string, env: Environment, input: { flows: unknown; credentials?: unknown; runtimeRev?: string; label?: string; draftRevision: number }) {
  await access(client, actor, id, env, "deploy")
  const flows = withoutCredentials(graph(input.flows)), version = randomUUID()
  await client.query("INSERT INTO flow_versions(id,project_id,environment,graph,credentials_enc,runtime_rev,label,created_by) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8::bigint)", [version, id, env, JSON.stringify(flows), input.credentials ? encryptSecret(JSON.stringify(input.credentials)) : null, input.runtimeRev || null, input.label?.slice(0, 120) || "Deploy", actor.userId])
  const updated = await client.query("UPDATE flow_environments SET deployed_version=$3,draft=$4::jsonb,revision=revision+1,draft_credentials_enc=NULL,updated_at=now() WHERE project_id=$1 AND environment=$2 AND revision=$5 RETURNING revision", [id, env, version, JSON.stringify(flows), input.draftRevision])
  if (!updated.rows.length) throw new HttpError(409, "Draft changed during publication", "revision_conflict")
  await audit(client, actor, id, env, "runtime.deploy", { version, runtimeRev: input.runtimeRev })
  return { version, draftRevision: updated.rows[0].revision }
}
