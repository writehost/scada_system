export type FlowNode = { id: string; name: string; enabled: boolean; position: { x: number; y: number }; config: Record<string, string> }
export type FlowEdge = { id: string; from: string; to: string; port: "out" | "o1" | "o2" }
export type FlowDraft = { schemaVersion: 1; name: string; environment: string; nodes: FlowNode[]; edges: FlowEdge[] }
export type RunStep = { nodeId: string; nodeName: string; status: "success" | "skipped" | "warning"; message: string }
export type RunResult = { mode: "demo" | "live"; id: string; steps: RunStep[] }
export interface FlowDataSource {
  readonly mode: "demo" | "live"
  run(draft: FlowDraft, payload: Record<string, unknown>): Promise<RunResult>
  saveDraft(draft: FlowDraft): Promise<{ version: string }>
}
