import type { FlowDataSource, FlowDraft, RunResult, RunStep } from "./contracts.ts"

export function validateGraph(draft: FlowDraft): void {
  if (!draft.nodes.length) throw new Error("A workflow must contain a node")
  const ids = new Set(draft.nodes.map((node) => node.id))
  if (ids.size !== draft.nodes.length) throw new Error("Node IDs must be unique")
  for (const edge of draft.edges) if (!ids.has(edge.from) || !ids.has(edge.to)) throw new Error("An edge references a missing node")
  const done = new Set<string>(), visiting = new Set<string>()
  function visit(id: string) {
    if (visiting.has(id)) throw new Error("This demo requires an acyclic workflow")
    if (done.has(id)) return
    visiting.add(id)
    for (const edge of draft.edges.filter((item) => item.from === id)) visit(edge.to)
    visiting.delete(id); done.add(id)
  }
  for (const node of draft.nodes) visit(node.id)
}

/** Local simulation only: deliberately has no fetch, device driver, or production credentials. */
export function simulateGraph(draft: FlowDraft, payload: Record<string, unknown>): RunResult {
  validateGraph(draft)
  if (typeof payload.valid !== "boolean") throw new Error("Test payload must include a boolean valid field")
  const result: RunStep[] = []
  const visited = new Set<string>()
  function run(id: string) {
    if (visited.has(id)) return
    visited.add(id)
    const node = draft.nodes.find((item) => item.id === id)!
    result.push({ nodeId: id, nodeName: node.name, status: !node.enabled ? "skipped" : id === "n6" ? "warning" : "success", message: !node.enabled ? "Disabled · passed through in demo" : id === "n6" ? "Simulated printer offline · no physical request" : "Sample event processed locally" })
    for (const edge of draft.edges.filter((item) => item.from === id)) {
      if (node.enabled && edge.port === "o1" && !payload.valid) continue
      if (node.enabled && edge.port === "o2" && payload.valid) continue
      run(edge.to)
    }
  }
  run(draft.nodes.find((node) => node.id === "n1")?.id || draft.nodes[0]?.id)
  return { mode: "demo", id: `demo-${Date.now()}`, steps: result }
}

export function createDemoDataSource(storage: Pick<Storage, "setItem">): FlowDataSource {
  return {
    mode: "demo",
    run: async (draft, payload) => simulateGraph(draft, payload),
    saveDraft: async (draft) => {
      validateGraph(draft)
      const version = new Date().toISOString()
      storage.setItem("scada-flow:demo:workflow:v1", JSON.stringify({ ...draft, version }))
      return { version }
    },
  }
}
