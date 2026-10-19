import assert from "node:assert/strict"
import test from "node:test"
import Builder, { NODES, WIRES } from "../components/flow/generated/builder.model.js"
import Templates, { T } from "../components/flow/generated/templates.model.js"
import Alerts from "../components/flow/generated/mobile-alerts.model.js"
import { simulateGraph, validateGraph } from "../lib/flow/demo.ts"

function draft() {
  return { schemaVersion: 1, name: "receiving.line-2", environment: "dev", nodes: NODES.map((n) => ({ id: n.id, name: n.title, enabled: true, position: { x: n.x, y: n.y }, config: Object.fromEntries(n.fields) })), edges: WIRES.map(([id, from, to, port]) => ({ id, from, to, port })) }
}
test("moving a node preserves graph connections and updates wire geometry", () => {
  const model = new Builder({})
  const before = model.renderVals().w.w1.d
  model.moveTo("n1", 100, 120)
  assert.notEqual(model.renderVals().w.w1.d, before)
  assert.equal(model.renderVals().nodes.length, 9)
  model.moveTo("n5", 90000, -1000)
  assert.ok(model.state.pos.n5.x + 196 <= 904)
  assert.ok(model.state.pos.n5.y >= 0)
})
test("keyboard dragging is usable without a pointer", () => {
  const model = new Builder({}), before = model.state.pos.n1.x
  model.renderVals().nodes.find((n) => n.id === "n1").key({ key: "ArrowRight", shiftKey: true, preventDefault() {} })
  assert.equal(model.state.pos.n1.x, before + 32)
})
test("valid and reject sample payloads follow different switch branches", () => {
  const valid = simulateGraph(draft(), { valid: true }).steps.map((step) => step.nodeId)
  const invalid = simulateGraph(draft(), { valid: false }).steps.map((step) => step.nodeId)
  assert.ok(valid.includes("n5") && !valid.includes("n8"))
  assert.ok(invalid.includes("n8") && invalid.includes("n9") && !invalid.includes("n5"))
})
test("graph validation rejects dangling edges and cycles", () => {
  const broken = draft(); broken.edges[0].to = "missing"
  assert.throws(() => validateGraph(broken), /missing node/)
  const cycle = draft(); cycle.edges.push({ id: "cycle", from: "n9", to: "n1", port: "out" })
  assert.throws(() => validateGraph(cycle), /acyclic/)
  assert.throws(() => simulateGraph(draft(), { valid: "yes" }), /boolean/)
})
test("template filters and alert acknowledgment update the supplied models", () => {
  const templates = new Templates({})
  templates.renderVals().filters.find((filter) => filter.label === "Quality").pick()
  assert.ok(templates.renderVals().cards.every((card) => card.area === "QUALITY"))
  const alerts = new Alerts({}), before = alerts.renderVals().openCount
  alerts.renderVals().alerts[0].ack()
  assert.equal(alerts.renderVals().openCount, before - 1)
})

test("importing a template creates an isolated, connected editable graph", () => {
  const model = new Builder({}), original = new Builder({})
  model.loadTemplate(T[1])
  assert.equal(model.nodes.length, T[1].steps.length)
  assert.equal(model.wires.length, model.nodes.length - 1)
  model.moveTo(model.nodes[0].id, 80, 80)
  assert.equal(original.nodes.length, 9)
  assert.notEqual(model.state.pos[model.nodes[0].id].x, original.state.pos.n1.x)
  validateGraph({ schemaVersion: 1, name: T[1].name, environment: "dev", nodes: model.nodes.map(n => ({id:n.id,name:n.title,enabled:true,position:model.state.pos[n.id],config:{}})), edges: model.wires.map(([id,from,to,port]) => ({id,from,to,port})) })
})
