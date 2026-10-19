import { DCLogic } from "../model.js";
declare class Component extends DCLogic {}
export default Component;
export const NODES: Array<{id: string; title: string; x: number; y: number; fields: Array<[string,string]>}>;
export const WIRES: Array<[string,string,string,"out"|"o1"|"o2"]>;
export type SourceNode = typeof NODES[number];
export interface TemplateSpec { id: string; name: string; steps: Array<[string,string]> }
