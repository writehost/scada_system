import { DCLogic } from "../model.js";
const FLOWS = [
  { id: 'f1', name: 'receiving.line-2', meta: '1 284 events/min · v14', on: true },
  { id: 'f2', name: 'codes.reject-line-2', meta: 'grade A 98.6% · v9', on: true },
  { id: 'f3', name: 'yard.gate-sync', meta: 'gateway degraded · v21', on: true, warn: true },
  { id: 'f4', name: 'fifo.morning-sweep', meta: 'next run 06:00 · v6', on: true },
  { id: 'f5', name: 'oee.downtime', meta: 'paused · maintenance', on: false }
];

class Component extends DCLogic {
  constructor(props) {
    super(props);
    const on = {};
    FLOWS.forEach((f) => { on[f.id] = f.on; });
    this.state = { on };
  }

  renderVals() {
    const st = this.state.on;
    const flows = FLOWS.map((f, i) => {
      const on = st[f.id];
      return {
        name: f.name, on,
        meta: on ? (f.id === 'f5' ? 'running · resumed by you' : f.meta) : 'paused',
        metaInk: !on ? '#8A928A' : f.warn ? '#F5B841' : '#8A928A',
        aria: (on ? 'Pause ' : 'Resume ') + f.name,
        align: on ? 'flex-end' : 'flex-start',
        track: on ? '#C6F432' : 'rgba(255,255,255,0.12)',
        knob: on ? '#0A0C05' : '#C9D0C7',
        sep: i < FLOWS.length - 1 ? 'rgba(255,255,255,0.06)' : 'transparent',
        toggle: () => this.setState({ on: Object.assign({}, st, { [f.id]: !on }) })
      };
    });
    return { flows, liveCount: flows.filter((f) => f.on).length };
  }
}
export default Component;
