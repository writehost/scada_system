/** State adapter for the supplied design models. No browser or network work here. */
export class DCLogic {
  constructor() { this.state = {}; this.onChange = () => {}; }
  setState(patch) { this.state = { ...this.state, ...patch }; this.onChange(); }
  renderVals() { return {}; }
}
