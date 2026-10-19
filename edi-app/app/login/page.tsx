"use client"

import { Suspense, useEffect, useState } from "react"
import { useSearchParams } from "next/navigation"
import { Button, ErrorLine, Input } from "@/components/ui"

function LoginForm() {
  const params = useSearchParams()
  const [login, setLogin] = useState("")
  const [password, setPassword] = useState("")
  const [totp, setTotp] = useState("")
  const [error, setError] = useState(params.get("error") || "")
  const [busy, setBusy] = useState(false)
  const [scadaId, setScadaId] = useState(false)
  const [passwordAllowed, setPasswordAllowed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [otpRequired, setOtpRequired] = useState(false)
  const next = params.get("next") || "/"
  useEffect(() => {
    fetch("/api/auth/providers")
      .then((r) => r.json())
      .then((d) => { setScadaId(Boolean(d.scadaId)); setPasswordAllowed(Boolean(d.password)); setLoaded(true) })
      .catch(() => { setScadaId(false); setLoaded(true) })
  }, [])
  const go = next.startsWith("/") && !next.startsWith("//") ? next : "/"
  return (
    <main className="grid min-h-full place-items-center p-4">
      <section className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm">
        <div className="mb-5 flex items-center gap-3">
          <img src="/icon.svg" alt="" className="size-10" />
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">SCADA System</p>
            <h1 className="text-xl font-bold">Документооборот</h1>
          </div>
        </div>
        {scadaId && <form
          className="space-y-2.5"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError("")
            try {
              const res = await fetch("/api/auth/scada-id/password", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ login, password, totp }),
              })
              const data = await res.json().catch(() => ({}))
              if (data.otpRequired) {
                setOtpRequired(true)
                setError(data.error || "Введите код подтверждения")
                setBusy(false)
                return
              }
              if (!res.ok) throw new Error(data.error || "Неверный логин, пароль или код")
              window.location.href = go
            } catch (err) {
              setError((err as Error).message)
              setBusy(false)
            }
          }}
        >
          <Input className="h-10" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Логин" aria-label="Логин" autoComplete="username" required autoFocus />
          <Input className="h-10" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Пароль" aria-label="Пароль" autoComplete="current-password" required />
          {otpRequired && <Input className="h-10" inputMode="numeric" autoComplete="one-time-code" value={totp} onChange={(e) => setTotp(e.target.value)} placeholder="Код с телефона" aria-label="Код с телефона" required />}
          <ErrorLine error={error} />
          <Button type="submit" variant="primary" className="h-10 w-full" busy={busy}>Войти</Button>
        </form>}
        {passwordAllowed && !scadaId && <form
          className="space-y-2.5"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError("")
            try {
              const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ login, password }) })
              const data = await res.json().catch(() => ({}))
              if (!res.ok) throw new Error(data.error || "Не удалось войти")
              window.location.href = go
            } catch (err) {
              setError((err as Error).message)
              setBusy(false)
            }
          }}
        >
          <Input className="h-10" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="Логин" aria-label="Логин" autoComplete="username" required autoFocus />
          <Input className="h-10" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Пароль" aria-label="Пароль" autoComplete="current-password" required />
          <ErrorLine error={error} />
          <Button type="submit" variant="primary" className="h-10 w-full" busy={busy}>Войти</Button>
        </form>}
        {!scadaId && !passwordAllowed && <ErrorLine error={error} />}
        {loaded && !scadaId && !passwordAllowed && <p className="text-sm text-muted-foreground">Вход временно недоступен: администратор завершает подключение SCADA ID.</p>}
        <p className="mt-4 text-xs text-muted-foreground">Учётные записи и организации общие для экосистемы SCADA System — отдельной регистрации в EDI нет.</p>
      </section>
    </main>
  )
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  )
}
