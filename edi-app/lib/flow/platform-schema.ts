import type { PoolClient } from "pg"

export const FLOW_DDL = `
CREATE TABLE IF NOT EXISTS flow_projects (
 id UUID PRIMARY KEY, site_id INT NOT NULL REFERENCES wms_sites(site_id),
 name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', site_name TEXT NOT NULL DEFAULT 'Main site',
 created_by BIGINT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), deleted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS flow_projects_site ON flow_projects(site_id) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS flow_members (
 project_id UUID NOT NULL REFERENCES flow_projects(id), user_id BIGINT NOT NULL REFERENCES wms_users(user_id),
 role TEXT NOT NULL CHECK(role IN ('viewer','editor','operator','admin')),
 PRIMARY KEY(project_id,user_id)
);
CREATE TABLE IF NOT EXISTS flow_environments (
 project_id UUID NOT NULL REFERENCES flow_projects(id), environment TEXT NOT NULL CHECK(environment IN ('dev','staging','production')),
 draft JSONB NOT NULL DEFAULT '[]', revision INT NOT NULL DEFAULT 0, deployed_version UUID,
 allow_code BOOLEAN NOT NULL DEFAULT FALSE, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,environment)
);
ALTER TABLE flow_environments ADD COLUMN IF NOT EXISTS draft_credentials_enc TEXT;
ALTER TABLE flow_environments ADD COLUMN IF NOT EXISTS allow_wms BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE flow_environments ADD COLUMN IF NOT EXISTS wms_granted_by BIGINT;
CREATE TABLE IF NOT EXISTS flow_versions (
 id UUID PRIMARY KEY, project_id UUID NOT NULL REFERENCES flow_projects(id), environment TEXT NOT NULL,
 graph JSONB NOT NULL, credentials_enc TEXT, runtime_rev TEXT, label TEXT NOT NULL,
 created_by BIGINT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS flow_audit (
 id BIGSERIAL PRIMARY KEY, site_id INT NOT NULL, project_id UUID, environment TEXT,
 user_id BIGINT NOT NULL, action TEXT NOT NULL, detail JSONB NOT NULL DEFAULT '{}',
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS flow_blocks (
 id UUID PRIMARY KEY, site_id INT NOT NULL REFERENCES wms_sites(site_id), name TEXT NOT NULL,
 category TEXT NOT NULL DEFAULT 'SCADA custom', description TEXT NOT NULL DEFAULT '',
 graph JSONB NOT NULL, version INT NOT NULL DEFAULT 1, created_by BIGINT NOT NULL,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`

// Additive, serialized migration, independent of EDI/WMS schema versions.
export async function ensureFlowSchema(client: PoolClient) {
  const ready = async () => (await client.query(`SELECT
    to_regclass('flow_projects') IS NOT NULL AND to_regclass('flow_members') IS NOT NULL
    AND to_regclass('flow_versions') IS NOT NULL AND to_regclass('flow_audit') IS NOT NULL
    AND to_regclass('flow_blocks') IS NOT NULL
    AND (SELECT count(*)=3 FROM information_schema.columns WHERE table_schema=current_schema()
      AND table_name='flow_environments' AND column_name IN ('draft_credentials_enc','allow_wms','wms_granted_by')) AS ready`)).rows[0].ready
  if (await ready()) return
  // Keep the migration lock until transaction completion; releasing it before
  // PostgreSQL's DDL locks are released can deadlock concurrent API requests.
  await client.query("SELECT pg_advisory_xact_lock(71931025)")
  if (!(await ready())) await client.query(FLOW_DDL)
}
