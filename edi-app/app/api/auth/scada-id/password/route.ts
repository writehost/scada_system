import { NextResponse } from "next/server"
import { findOrgsForPerson, pickOrg } from "@/lib/auth/identity.ts"
import { publicOrigin } from "@/lib/auth/origin.ts"
import { ediRolesFromScada, exchangePassword, loadScadaIdConfig, resolvePermissions, upsertUserFromScadaId } from "@/lib/auth/scada-id.ts"
import { createSessionToken, EDI_SESSION_COOKIE, sessionCookieOptions, SESSION_TTL_SEC } from "@/lib/auth/session.ts"
import { withClient, withTx } from "@/lib/db.ts"
import { errorResponse, prepare, jsonBody } from "@/lib/http.ts"
import { recordEvent } from "@/lib/edi/audit.ts"
import { assertSameOrigin } from "@/lib/auth/csrf.ts"
import { saveOidcSession } from "@/lib/auth/oidc-sessions.ts"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function POST(req: Request) {
  try { assertSameOrigin(req) } catch (e) { return errorResponse(e) }
  let body: { login?: string; password?: string; totp?: string }
  try {
    body = await jsonBody(req)
  } catch (e) {
    return errorResponse(e)
  }
  const login = String(body.login ?? "").trim()
  const password = String(body.password ?? "")
  const totp = String(body.totp ?? "").replace(/\s/g, "")
  if (!login || !password) return NextResponse.json({ error: "Введите логин и пароль" }, { status: 400 })
  try {
    await withClient(prepare)
    const outcome = await withTx(async (client) => {
      const cfg = await loadScadaIdConfig(client, publicOrigin(req))
      if (!cfg) return { kind: "error" as const, status: 503, error: "Вход не настроен" }
      let tokens = await exchangePassword(cfg, login, password, totp || undefined)
      if (!tokens.access_token && !totp) {
        const probe = await fetch(`${cfg.apiUrl.replace(/\/$/, "")}/api/v1/admin/wms-needs-otp`, {
          method: "POST",
          headers: { Authorization: `Bearer ${cfg.clientSecret}`, "Content-Type": "application/json" },
          body: JSON.stringify({ username: login }),
          cache: "no-store",
          signal: AbortSignal.timeout(8_000),
        }).catch(() => null)
        const info = (await probe?.json().catch(() => null)) as { otp?: boolean } | null
        if (info?.otp) return { kind: "otp" as const }
      }
      if (!tokens.access_token) {
        const detail = (tokens.error_description || "").toLowerCase()
        const needsCode = !totp && (detail.includes("totp") || detail.includes("otp"))
        return { kind: "denied" as const, otp: needsCode }
      }
      const perms = await resolvePermissions(cfg, tokens.access_token)
      const roles = ediRolesFromScada(perms)
      if (roles.length === 0) return { kind: "error" as const, status: 403, error: `${perms.email || "Пользователь"} не имеет доступа к SCADA EDI` }
      const siteCode = perms.organization?.site_code || ""
      if (!siteCode) return { kind: "error" as const, status: 403, error: "SCADA ID не подтвердил организацию пользователя" }
      const site = await client.query<{ site_id: number }>(
        `SELECT site_id FROM wms_sites WHERE is_active AND lower(site_code) = lower($1) LIMIT 1`,
        [siteCode]
      )
      if (!site.rows[0]) return { kind: "error" as const, status: 403, error: `Организация «${siteCode}» не найдена в SCADA System` }
      const user = await upsertUserFromScadaId(client, site.rows[0].site_id, perms, roles)
      const orgs = (await findOrgsForPerson(client, { login: user.login, externalCode: user.externalCode }))
        .filter((org) => org.siteId === site.rows[0].site_id)
      const active = pickOrg(orgs, siteCode)
      if (!active) return { kind: "error" as const, status: 403, error: "Нет доступа к SCADA EDI" }
      await recordEvent(client, { siteId: active.siteId, actorUserId: active.userId, actorName: user.displayName, action: "auth.login", details: { via: "scada-id" } })
      const sid = await saveOidcSession(client, active.siteId, active.userId, perms, tokens)
      return { kind: "ok" as const, session: { sid, userId: active.userId, login: user.login, fio: user.displayName, siteId: active.siteId, siteCode: active.siteCode, orgs, via: "scada-id" as const } }
    })
    if (outcome.kind === "otp") return NextResponse.json({ error: "Введите код подтверждения", otpRequired: true }, { status: 401 })
    if (outcome.kind === "denied") {
      return NextResponse.json(
        { error: outcome.otp ? "Введите код подтверждения" : "Неверный логин, пароль или код", otpRequired: outcome.otp || undefined },
        { status: 401 }
      )
    }
    if (outcome.kind === "error") return NextResponse.json({ error: outcome.error }, { status: outcome.status })
    const res = NextResponse.json({ ok: true, user: { login: outcome.session.login, fio: outcome.session.fio } })
    res.cookies.set(EDI_SESSION_COOKIE, await createSessionToken(outcome.session), sessionCookieOptions(SESSION_TTL_SEC))
    return res
  } catch (e) {
    return errorResponse(e)
  }
}
