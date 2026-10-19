"use client"

import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, Download, Menu, X } from "lucide-react"
import { renderDesign, type Design } from "./render-design"
import type { DCLogic } from "./model.js"
import { NODES, WIRES } from "./generated/builder.model.js"
import { createDemoDataSource } from "@/lib/flow/demo.ts"
import type { FlowDraft } from "@/lib/flow/contracts.ts"
import Overview from "./generated/overview.model.js"
import Builder from "./generated/builder.model.js"
import Integrations from "./generated/integrations.model.js"
import Templates from "./generated/templates.model.js"
import { T as TEMPLATE_SPECS } from "./generated/templates.model.js"
import Runtime from "./generated/runtime.model.js"
import Cloud from "./generated/cloud.model.js"
import MobileRuntime from "./generated/mobile-runtime.model.js"
import MobileAlerts from "./generated/mobile-alerts.model.js"
import MobileControl from "./generated/mobile-control.model.js"

const MODELS = { overview: Overview, builder: Builder, integrations: Integrations, templates: Templates, runtime: Runtime, cloud: Cloud, "mobile-runtime": MobileRuntime, "mobile-alerts": MobileAlerts, "mobile-control": MobileControl }
export type ScreenName = keyof typeof MODELS
const NAV = [["Overview", ""], ["Builder", "/builder"], ["Integrations", "/integrations"], ["Templates", "/templates"], ["Runtime", "/runtime"], ["Cloud", "/cloud"], ["Mobile", "/mobile"]]
type GraphModel = DCLogic & { nodes: typeof NODES; wires: typeof WIRES; loadTemplate: (template: typeof TEMPLATE_SPECS[number]) => void }

export function FlowScreen({ screen, design }: { screen: ScreenName; design: Design }) {
  const [model] = useState<DCLogic>(() => new MODELS[screen]({}))
  const [, refresh] = useReducer((value: number) => value + 1, 0)
  const [menu, setMenu] = useState(false)
  const [dialog, setDialog] = useState("")
  const [notice, setNotice] = useState("")
  const [width, setWidth] = useState(904)
  const [manualZoom, setManualZoom] = useState<number | null>(null)
  const [range, setRange] = useState("24h")
  const [integrationFilter, setIntegrationFilter] = useState("All")
  const [search, setSearch] = useState("")
  const [alertFilter, setAlertFilter] = useState("Open")
  const [propertyTab, setPropertyTab] = useState("Properties")
  const [debugTab, setDebugTab] = useState("Debug")
  const [payload, setPayload] = useState('{\n  "event": "pallet.received",\n  "valid": true,\n  "sscc": "046071230000184522"\n}')
  const [payloadError, setPayloadError] = useState("")
  const stage = useRef<HTMLDivElement | null>(null)
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const initial = useRef(model.state)
  const storageKey = `scada-flow:demo:${screen}:v1`
  const persistence = useRef(storageKey)
  useEffect(() => {
    let persistenceKey = storageKey
    if (screen === "builder") {
      const template = TEMPLATE_SPECS.find((item) => item.id === new URL(location.href).searchParams.get("template"))
      if (template) {
        ;(model as GraphModel).loadTemplate(template)
        initial.current = model.state
        persistenceKey += `:${template.id}`
        refresh()
      }
    }
    persistence.current = persistenceKey
    model.onChange = () => {
      refresh()
      try { localStorage.setItem(persistenceKey, JSON.stringify(model.state)) } catch { /* storage may be unavailable */ }
    }
    // Restore only validated graph coordinates; saved data can never change the graph topology.
    if (screen === "builder") {
      try {
        const saved = JSON.parse(localStorage.getItem(persistenceKey) || "{}")
        const original = model.state.pos as Record<string, { x: number; y: number }>
        const pos = { ...original }
        for (const id of Object.keys(original)) {
          const candidate = saved.pos?.[id]
          if (Number.isFinite(candidate?.x) && Number.isFinite(candidate?.y)) pos[id] = { x: Math.max(8, Math.min(704, candidate.x)), y: Math.max(8, Math.min(532, candidate.y)) }
        }
        const enabled = { ...(model.state.enabled as Record<string, boolean>) }
        for (const id of Object.keys(enabled)) if (typeof saved.enabled?.[id] === "boolean") enabled[id] = saved.enabled[id]
        const fieldEdits: Record<string, string> = {}
        for (const node of (model as GraphModel).nodes) for (const [name] of node.fields) {
          const key = `${node.id}:${name}`, value = saved.fieldEdits?.[key]
          if (typeof value === "string" && value.length <= 2048) fieldEdits[key] = value
        }
        model.setState({ pos, enabled, fieldEdits, env: ["dev", "staging", "production"].includes(saved.env) ? saved.env : "production" })
      } catch { /* invalid browser draft: retain the approved graph */ }
    }
    return () => { model.onChange = () => {} }
  }, [model, screen, storageKey])
  const stageRef = useCallback((element: HTMLDivElement | null) => { stage.current = element }, [])
  useEffect(() => {
    if (!stage.current) return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(stage.current)
    return () => observer.disconnect()
  }, [screen])
  useEffect(() => {
    const element = dialogRef.current
    if (!element) return
    if (dialog && !element.open) element.showModal()
    if (!dialog && element.open) element.close()
  }, [dialog])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(""), 5000)
    return () => clearTimeout(timer)
  }, [notice])
  const zoom = manualZoom ?? Math.min(1, Math.max(0.2, (width - 20) / 904))
  const values = model.renderVals()
  if (screen === "builder" && Array.isArray(values.logs) && debugTab !== "Debug") values.logs = values.logs.filter((log: Record<string, unknown>) => debugTab === "Problems" ? ["ERROR", "WARN"].includes(String(log.lvl)) : log.lvl === "INFO")
  if (screen === "runtime" && range !== "24h") {
    const readout = values.readout as Record<string, unknown>
    readout.t = `${range} demo window · sample data`
    if (Array.isArray(values.bars)) values.bars = values.bars.slice(range === "1h" ? -6 : 0).map((bar, index) => ({ ...bar, h: range === "7d" ? String(30 + ((index * 17) % 65)) : range === "30d" ? String(20 + ((index * 13) % 75)) : bar.h }))
  }
  if (Array.isArray(values.cards) && search) values.cards = values.cards.filter((card: Record<string, unknown>) => `${card.name} ${card.desc}`.toLowerCase().includes(search.toLowerCase()))
  if (screen === "mobile-alerts" && Array.isArray(values.alerts)) values.alerts = values.alerts.filter((alert: Record<string, unknown>) => alertFilter === "Acknowledged" ? alert.acked : alertFilter === "Resolved" ? false : alert.open)

  function action(label: string) {
    if (label === "Apps") { setMenu(!menu); return }
    if (label === "Zoom out" || label === "Zoom in") { setManualZoom(Math.min(1.5, Math.max(0.3, zoom + (label === "Zoom in" ? 0.1 : -0.1)))); return }
    if (label === "Fit") { setManualZoom(null); return }
    if (["1h", "24h", "7d", "30d"].includes(label)) { setRange(label); setNotice(`Demo runtime · ${label} sample window`); return }
    if (screen === "integrations" && ["All", "Ecosystem", "Edge", "External"].includes(label)) { setIntegrationFilter(label); return }
    if (screen === "mobile-alerts" && ["Open", "Acknowledged", "Resolved"].includes(label)) { setAlertFilter(label); return }
    setDialog(label || "Select site")
  }
  function draft(): FlowDraft {
    const nodes = screen === "builder" ? (model as GraphModel).nodes : NODES
    const wires = screen === "builder" ? (model as GraphModel).wires : WIRES
    const positions = model.state.pos as Record<string, { x: number; y: number }> | undefined
    const enabled = model.state.enabled as Record<string, boolean> | undefined
    const edits = model.state.fieldEdits as Record<string, string> | undefined
    return { schemaVersion: 1, name: String(model.state.name || "receiving.line-2"), environment: String(model.state.env || "dev"), nodes: nodes.map((node) => ({ id: node.id, name: node.title, enabled: enabled?.[node.id] !== false, position: positions?.[node.id] || { x: node.x, y: node.y }, config: Object.fromEntries(node.fields.map(([key, value]) => [key, edits?.[`${node.id}:${key}`] ?? value])) })), edges: wires.map(([id, from, to, port]) => ({ id, from, to, port })) }
  }
  async function simulate() {
    let input: Record<string, unknown>
    try { input = JSON.parse(payload); if (!input || Array.isArray(input) || typeof input !== "object") throw new Error("Expected a JSON object") }
    catch { setPayloadError("Enter a valid JSON object with a boolean valid field."); return }
    const now = new Date().toLocaleTimeString("en-GB", { hour12: false })
    try {
      const result = await createDemoDataSource(localStorage).run(draft(), input)
      const rows = result.steps.map((step) => [now, step.status === "warning" ? "WARN" : "INFO", step.nodeName, step.message])
      model.setState({ drawer: true, extraLogs: [...rows, ...(model.state.extraLogs as unknown[])] })
    } catch (error) { setPayloadError((error as Error).message); return }
    setDialog(""); setNotice("Demo test completed. No production systems were contacted.")
  }
  async function saveDemo() {
    try { await createDemoDataSource(localStorage).saveDraft(draft()); localStorage.setItem(persistence.current, JSON.stringify(model.state)); setNotice("Demo draft saved in this browser. No production deployment was made.") }
    catch { setNotice("Browser storage is unavailable. Download the draft instead.") }
    setDialog("")
  }
  function download() {
    const bytes = new Blob([JSON.stringify({ product: "SCADA Flow", mode: "demo", screen, draft: draft() }, null, 2)], { type: "application/json" })
    const url = URL.createObjectURL(bytes)
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "scada-flow-demo.json"; anchor.click()
    URL.revokeObjectURL(url)
  }
  return <div className={`flow-root flow-${screen}`} data-range={range} data-connectors={integrationFilter} data-alert-filter={alertFilter}>
    {design.fonts.map((href) => <link key={href} rel="stylesheet" href={href} />)}
    <style>{`@scope (.flow-root) { ${design.css} }`}</style>
    {renderDesign(design.nodes, { values, zoom, stageRef, action, propertyTab, debugTab, tab: (kind, value) => kind === "property" ? setPropertyTab(value) : setDebugTab(value), controls: screen === "integrations" ? Object.fromEntries(["All", "Ecosystem", "Edge", "External"].map((key) => [key, key === integrationFilter])) : screen === "runtime" ? Object.fromEntries(["1h", "24h", "7d", "30d"].map((key) => [key, key === range])) : screen === "mobile-alerts" ? Object.fromEntries(["Open", "Acknowledged", "Resolved"].map((key) => [key, key === alertFilter])) : {}, query: (query) => { setSearch(query); if (screen === "builder") model.setState({ query }) }, field: (key, value) => model.setState({ fieldEdits: { ...(model.state.fieldEdits as Record<string, string>), [`${model.state.selected}:${key}`]: value } }) })}
    <div className="flow-demo-navigation"><button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu}><Menu size={14} /> SCADA Flow <span>Interactive demo</span></button>
      {menu && <nav aria-label="Flow navigation">{NAV.map(([label, path]) => <Link key={label} href={`/flow${path}`} onClick={() => setMenu(false)}>{label}<ArrowUpRight size={13} /></Link>)}<Link href="/">SCADA EDI<ArrowUpRight size={13} /></Link><button type="button" onClick={download}><Download size={13} />Download demo draft</button></nav>}
    </div>
    {notice && <div role="status" className="flow-toast">{notice}</div>}
    <dialog ref={dialogRef} className="flow-dialog" onCancel={() => setDialog("")} onClick={(event) => { if (event.target === event.currentTarget) setDialog("") }}>
      <button className="flow-close" aria-label="Close dialog" onClick={() => setDialog("")}><X size={18} /></button>
      <span className="flow-eyebrow">SCADA FLOW · DEMO WORKSPACE</span><h2>{dialog}</h2>
      <p>This workspace uses sample data. Changes stay in your browser. Connect a runtime, organization permissions and verified connectors before using production operations.</p>
      {dialog === "Test run" ? <><label>Test payload<textarea value={payload} onChange={(event) => { setPayload(event.target.value); setPayloadError("") }} aria-label="Test payload" aria-invalid={!!payloadError} /></label>{payloadError && <p role="alert">{payloadError}</p>}<button className="flow-primary" onClick={() => void simulate()}>Run local demo</button></> : <><div className="flow-dialog-actions"><button className="flow-primary" onClick={() => void saveDemo()}>Save demo draft</button><button onClick={download}>Download JSON</button></div><Link href="/flow/builder" onClick={() => setDialog("")}>Open builder <ArrowUpRight size={14} /></Link></>}
      <button className="flow-reset" onClick={() => { model.setState(initial.current); setDialog(""); setNotice("Demo restored to the approved example.") }}>Restore sample workspace</button>
    </dialog>
  </div>
}
