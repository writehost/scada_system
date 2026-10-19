import { DCLogic } from "../model.js";
const ERR = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16.5v.01';
const WARN = 'M12 3 2 20h20zM12 10v4M12 17.5v.01';
const ALERTS = [
  { id: 'a1', kind: 'error', level: 'CRITICAL', ago: '2 min', title: 'Label printer ZT411 offline', body: 'Print SSCC label is retrying (2 of 5). Pallets at dock D2 wait for labels.', flow: 'receiving.line-2 · Print SSCC label', action: 'Open flow' },
  { id: 'a2', kind: 'warn', level: 'WARNING', ago: '43 min', title: 'Line 2 stopped 4m 12s', body: 'No reason code entered. OEE for this shift fell to 71%.', flow: 'oee.downtime · Line stop > 3 min', action: 'Add reason' },
  { id: 'a3', kind: 'error', level: 'ERROR', ago: '1 h', title: 'ERP rejected shipment posts', body: '401 Unauthorized. 12 messages parked in the dead-letter queue.', flow: 'shipment.notify · Post shipment', action: 'Replay 12' }
];

class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.state = { acked: {} };
  }

  renderVals() {
    const acked = this.state.acked;
    const alerts = ALERTS.map((a) => {
      const done = !!acked[a.id];
      const err = a.kind === 'error';
      return {
        level: a.level, ago: a.ago, title: a.title, body: a.body, flow: a.flow, action: a.action,
        open: !done, acked: done,
        icon: err ? ERR : WARN,
        ink: err ? '#FF9C8C' : '#F5B841',
        chip: err ? 'rgba(255,122,102,0.12)' : 'rgba(245,184,65,0.12)',
        border: done ? 'rgba(255,255,255,0.08)' : err ? 'rgba(255,122,102,0.3)' : 'rgba(245,184,65,0.25)',
        opacity: done ? '0.62' : '1',
        ack: () => this.setState({ acked: Object.assign({}, acked, { [a.id]: true }) })
      };
    });
    return { alerts, openCount: alerts.filter((a) => a.open).length };
  }
}
export default Component;
