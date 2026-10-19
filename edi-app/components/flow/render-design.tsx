"use client"

import { createElement, Fragment, type CSSProperties, type ReactNode } from "react"
import Link from "next/link"

export type DesignNode = string | { tag: string; attrs: Record<string, string | null>; children: DesignNode[] }
export type Design = { nodes: DesignNode[]; css: string; fonts: string[] }
type Scope = Record<string, unknown>
export type RenderContext = {
  values: Scope
  zoom: number
  field: (key: string, value: string) => void
  query: (value: string) => void
  action: (label: string) => void
  stageRef: (node: HTMLDivElement | null) => void
  controls: Record<string, boolean>
  propertyTab: string
  debugTab: string
  tab: (kind: "property" | "debug", value: string) => void
}

/** Bindings are property reads only. The design can never execute an expression. */
export function readBinding(path: string, values: Scope, scope: Scope): unknown {
  if (path === "true") return true
  if (path === "false") return false
  const parts = path.trim().split(".")
  if (parts.some((p) => !/^[a-zA-Z_$][\w$]*$/.test(p) || ["constructor", "prototype", "__proto__"].includes(p))) return undefined
  let result: unknown = Object.hasOwn(scope, parts[0]) ? scope[parts[0]] : values[parts[0]]
  for (const part of parts.slice(1)) result = result && typeof result === "object" ? (result as Scope)[part] : undefined
  return result
}

function bind(value: string, values: Scope, scope: Scope): unknown {
  const exact = value.match(/^{{([^{}]+)}}$/)
  if (exact) return readBinding(exact[1], values, scope)
  return value.replace(/{{([^{}]+)}}/g, (_, key: string) => String(readBinding(key, values, scope) ?? ""))
}

export function parseStyle(text: string): CSSProperties {
  const style: Record<string, string> = {}
  for (const declaration of text.split(";")) {
    const colon = declaration.indexOf(":")
    if (colon < 0) continue
    const name = declaration.slice(0, colon).trim().replace(/^-webkit-/, "Webkit-").replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())
    style[name] = declaration.slice(colon + 1).trim()
  }
  return style as CSSProperties
}

const ATTRS: Record<string, string> = {
  class: "className", tabindex: "tabIndex", viewbox: "viewBox", for: "htmlFor", readonly: "readOnly",
  onclick: "onClick", onpointerdown: "onPointerDown", onpointermove: "onPointerMove", onpointerup: "onPointerUp",
  onpointercancel: "onPointerCancel", onkeydown: "onKeyDown", onmouseenter: "onMouseEnter", onmouseleave: "onMouseLeave",
  "stroke-width": "strokeWidth", "stroke-linecap": "strokeLinecap", "stroke-linejoin": "strokeLinejoin",
  "stroke-dasharray": "strokeDasharray", "stroke-dashoffset": "strokeDashoffset", "fill-rule": "fillRule",
  "clip-rule": "clipRule", "stop-color": "stopColor", "stop-opacity": "stopOpacity", gradientunits: "gradientUnits",
  preserveaspectratio: "preserveAspectRatio", patternunits: "patternUnits", colspan: "colSpan",
  stddeviation: "stdDeviation", filterunits: "filterUnits", gradienttransform: "gradientTransform", "color-interpolation-filters": "colorInterpolationFilters",
  pathlength: "pathLength",
}
const TAGS: Record<string, string> = { lineargradient: "linearGradient", radialgradient: "radialGradient", clippath: "clipPath", textpath: "textPath", animatemotion: "animateMotion", fegaussianblur: "feGaussianBlur", femerge: "feMerge", femergenode: "feMergeNode" }
function textContent(node: DesignNode): string { return typeof node === "string" ? node : node.children.map(textContent).join("") }

export function renderDesign(nodes: DesignNode[], context: RenderContext, scope: Scope = {}): ReactNode {
  return nodes.map((node, index) => {
    if (typeof node === "string") {
      if (node === "100%") return `${Math.round(context.zoom * 100)}%`
      if (node === "receiving.line-2" && context.values.flowName) return String(context.values.flowName)
      return String(bind(node, context.values, scope) ?? "")
    }
    if (node.tag === "sc-if") return bind(node.attrs.value || "", context.values, scope) ? <Fragment key={index}>{renderDesign(node.children, context, scope)}</Fragment> : null
    if (node.tag === "sc-for") {
      const items = bind(node.attrs.list || "", context.values, scope)
      if (Array.isArray(items) && items.length === 0 && ["{{cards}}", "{{alerts}}"].includes(node.attrs.list || "")) return <p key={index} role="status" style={{ padding: 20, color: "#a3aba2", fontSize: 14 }}>No matching {node.attrs.list === "{{cards}}" ? "templates" : "demo alerts"}.</p>
      return Array.isArray(items) ? items.map((item, i) => <Fragment key={String((item as Scope)?.id ?? i)}>{renderDesign(node.children, context, { ...scope, [node.attrs.as || "item"]: item })}</Fragment>) : null
    }
    const props: Record<string, unknown> = { key: index }
    for (const [attribute, value] of Object.entries(node.attrs)) {
      if (attribute.startsWith("hint-") || value === null) continue
      const bound = bind(value, context.values, scope)
      const name = ATTRS[attribute] || (/^(aria|data)-/.test(attribute) ? attribute : attribute.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase()))
      props[name] = attribute === "style" ? parseStyle(String(bound ?? "")) : bound
    }
    const label = String(bind(textContent(node), context.values, scope) ?? "").trim()
    if (node.tag === "a" && props.href === "/flow/builder" && ["Use template", "Open in builder"].includes(label)) {
      const id = (context.values.sel as Scope)?.id
      if (id) props.href = `/flow/builder?template=${encodeURIComponent(String(id))}`
    }
    if (node.attrs.class === "glass" && node.tag === "div" && context.controls.Ecosystem !== undefined) {
      const category = label.includes("SCADA SYSTEM") ? "Ecosystem" : label.includes("EDGE DEVICES") ? "Edge" : (label.includes("EXTERNAL") || label.includes("MESSAGING")) ? "External" : ""
      if (category && !context.controls.All && !context.controls[category]) return null
    }
    if (node.tag === "button" && Object.hasOwn(context.controls, label)) {
      props["aria-pressed"] = context.controls[label]
      props.style = { ...(props.style as CSSProperties), color: context.controls[label] ? "#ecefe9" : "#8a928a", background: context.controls[label] ? "rgba(255,255,255,.10)" : "transparent" }
    }
    if (node.tag === "span" && ["Properties", "Input", "Output", "Docs"].includes(label)) {
      const active = context.propertyTab === label
      return <button key={index} type="button" role="tab" aria-selected={active} onClick={() => context.tab("property", label)} style={{ ...(props.style as CSSProperties), background: "none", border: 0, padding: 0, cursor: "pointer", color: active ? "#ecefe9" : "#8a928a", boxShadow: active ? "inset 0 -2px 0 #c6f432" : "none", font: "inherit" }}>{label}</button>
    }
    if (node.tag === "span" && ["Debug", "Runs", "Problems1"].includes(label.replace(/\s/g, ""))) {
      const key = label.startsWith("Problems") ? "Problems" : label
      const active = context.debugTab === key
      return <button key={index} type="button" role="tab" aria-selected={active} onClick={() => context.tab("debug", key)} style={{ ...(props.style as CSSProperties), height: 42, display: "flex", alignItems: "center", background: "none", border: 0, padding: 0, cursor: "pointer", color: active ? "#ecefe9" : "#8a928a", boxShadow: active ? "inset 0 -2px 0 #c6f432" : "none", font: "inherit" }}>{label}</button>
    }
    if (node.attrs.style?.startsWith("padding: 16px 18px; display: flex;") && context.propertyTab !== "Properties") {
      return <section key={index} className="flow-property-content" aria-label={context.propertyTab}><h3>{context.propertyTab}</h3>{context.propertyTab === "Docs" ? <p>Configure this node in Properties. The demo passes a sample event through the selected graph branch. Production execution requires a verified connector and organization permissions.</p> : <pre>{String((context.values.sel as Scope)?.payload || "{}")}</pre>}</section>
    }
    if (node.tag === "input" && props.type === "search") {
      props["aria-label"] = props.placeholder
      props.onChange = (event: React.ChangeEvent<HTMLInputElement>) => context.query(event.target.value)
    }
    // The reference's property value boxes become native editable fields, with the same styling.
    if (node.tag === "span" && node.children.length === 1 && node.children[0] === "{{f.v}}") {
      return createElement("input", { ...props, value: String((scope.f as Scope)?.v ?? ""), "aria-label": String((scope.f as Scope)?.k ?? "Property"), onChange: (event: React.ChangeEvent<HTMLInputElement>) => context.field(String((scope.f as Scope)?.k), event.target.value) })
    }
    if (node.tag === "button" && !props.onClick && !props.onPointerDown) props.onClick = () => context.action(String(props["aria-label"] || label))
    if (node.tag === "a" && props.href === "#") {
      if (label === "Sign in") props.href = "/login?next=%2Fflow%2Fbuilder"
      else if (/SCADA|Overview/.test(label)) props.href = "/flow"
      else if (["Builder", "Integrations", "Templates", "Runtime", "Cloud"].includes(label)) props.href = "/flow/" + label.toLowerCase()
      else if (label === "Flows") props.href = "/flow/templates"
      else { props.href = "#flow-dialog"; props.onClick = (event: React.MouseEvent) => { event.preventDefault(); context.action(label) } }
    }
    const children = renderDesign(node.children, context, scope)
    if (node.tag === "div" && node.attrs.style?.includes("width: 904px; height: 620px")) {
      props.style = { ...(props.style as CSSProperties), transform: `scale(${context.zoom})`, transformOrigin: "0 0", margin: 0 }
      return <div ref={context.stageRef} key={index} className="flow-stage-viewport"><div style={{ width: 904 * context.zoom, height: 620 * context.zoom, flex: "none" }}>{createElement("div", props, children)}</div></div>
    }
    if (node.tag === "a" && typeof props.href === "string" && props.href.startsWith("/")) return createElement(Link, props as { href: string }, children)
    return createElement(TAGS[node.tag] || node.tag, props, ...(["input", "img", "br", "hr", "link", "meta"].includes(node.tag) ? [] : [children]))
  })
}
