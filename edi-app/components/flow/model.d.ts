export class DCLogic {
  state: Record<string, unknown>;
  onChange: () => void;
  constructor(props?: unknown);
  setState(patch: Record<string, unknown>): void;
  renderVals(): Record<string, unknown>;
}
