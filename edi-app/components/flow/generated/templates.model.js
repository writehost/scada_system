import { DCLogic } from "../model.js";
const T = [
  { id: 'receiving', area: 'Warehouse', name: 'Pallet receiving automation', desc: 'Scan, verify, place and post a pallet without touching a keyboard.',
    long: 'Every inbound pallet is scanned at the dock, its codes verified, a FEFO cell assigned, the SSCC label printed and the goods receipt posted to ERP.',
    mods: ['WMS', 'TSD', 'Printer', 'ERP'], needs: 'WMS, 1 printer',
    steps: [['Pallet received', 'wms.receiving'], ['Verify DataMatrix', 'code.verify'], ['Assign FEFO cell', 'wms.place'], ['Print SSCC label', 'dev.printer'], ['Post goods receipt', 'erp.doc']] },
  { id: 'fifo', area: 'Warehouse', name: 'Expiration · FIFO control', desc: 'Find stock nearing expiry every morning and move it to the front.',
    long: 'A 06:00 schedule queries stock under 30 % shelf-life, blocks it from out-of-order picking, creates move-to-front tasks and tells the shift lead.',
    mods: ['WMS', 'Schedule', 'Telegram'], needs: 'WMS',
    steps: [['Every day · 06:00', 'core.cron'], ['Shelf-life < 30 %', 'wms.expiry'], ['Split by zone', 'core.switch'], ['Create move tasks', 'wms.move'], ['Notify shift lead', 'notify.tg']] },
  { id: 'line', area: 'Production', name: 'Production line event handling', desc: 'Turn raw PLC tag changes into clean line states in APS.',
    long: 'Tag changes from the line PLC are debounced, classified into run, stop, changeover or fault, written to the APS line state and mirrored on the andon light.',
    mods: ['PLC', 'APS', 'Andon'], needs: 'Edge gateway, APS',
    steps: [['PLC tag change', 'plc.tag'], ['Debounce 2 s', 'core.delay'], ['Classify event', 'core.switch'], ['Update line state', 'aps.line'], ['Set andon colour', 'dev.andon']] },
  { id: 'codes', area: 'Quality', name: 'Code verification · reject logic', desc: 'Grade every DataMatrix on the line and divert failures.',
    long: 'A vision camera reads each code, Code Analyzer grades it, and anything below grade C or with a bad crypto tail is diverted by the PLC and logged for the shift report.',
    mods: ['Camera', 'Code Analyzer', 'PLC'], needs: 'Camera, PLC output',
    steps: [['Camera frame', 'dev.camera'], ['Grade DataMatrix', 'code.verify'], ['Grade ≥ C?', 'core.switch'], ['Divert to reject', 'plc.write'], ['Log to shift report', 'rpt.shift']] },
  { id: 'moves', area: 'Logistics', name: 'Warehouse movement orchestration', desc: 'Split released orders into zone tasks and hand them to terminals.',
    long: 'When an order is released, lines are split by zone, move tasks are created in WMS, assigned to the nearest free TSD and closed when the destination cell is scanned.',
    mods: ['WMS', 'TSD', 'YMS'], needs: 'WMS, TSD fleet',
    steps: [['Order released', 'wms.order'], ['Split by zone', 'core.switch'], ['Create move tasks', 'wms.move'], ['Assign nearest TSD', 'dev.scanner'], ['Confirm on scan', 'wms.confirm']] },
  { id: 'ship', area: 'Logistics', name: 'Shipment event notifications', desc: 'Keep customers and the gate in sync from arrival to departure.',
    long: 'Gate arrival in YMS triggers QPass clearance; when loading completes the shipment is posted to ERP and the consignee gets an email with the SSCC list.',
    mods: ['YMS', 'QPass', 'ERP', 'Email'], needs: 'YMS, QPass',
    steps: [['Truck at gate', 'yms.gate'], ['Driver cleared', 'qpass.pass'], ['Loading complete', 'wms.ship'], ['Post shipment', 'erp.doc'], ['Email consignee', 'notify.mail']] },
  { id: 'printcam', area: 'Devices', name: 'Printer + camera workflow', desc: 'Print a label, verify it optically, reprint on failure.',
    long: 'Each printed label is checked by a camera at the printer exit. A poor grade triggers one reprint; a second failure stops the printer and raises a maintenance ticket.',
    mods: ['Printer', 'Camera', 'Code Analyzer'], needs: 'Printer, camera',
    steps: [['Print label', 'dev.printer'], ['Camera verifies', 'dev.camera'], ['Grade ≥ C?', 'core.switch'], ['Reprint once', 'dev.printer'], ['Release pallet', 'wms.release']] },
  { id: 'oee', area: 'Production', name: 'OEE · downtime alerts', desc: 'Escalate line stops before they become lost shifts.',
    long: 'A stop longer than 3 minutes fetches the reason code, recomputes the OEE window in APS, alerts the shift lead in Telegram and escalates to the plant manager after 15 minutes.',
    mods: ['PLC', 'APS', 'Telegram'], needs: 'Edge gateway, APS',
    steps: [['Line stop > 3 min', 'plc.tag'], ['Fetch reason code', 'aps.line'], ['Recompute OEE', 'aps.oee'], ['Alert shift lead', 'notify.tg'], ['Escalate at 15 min', 'core.delay']] }
];
const AREAS = ['All', 'Warehouse', 'Production', 'Quality', 'Logistics', 'Devices'];

class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.state = { area: 'All', sel: 'receiving' };
  }

  renderVals() {
    const s = this.state;
    const list = T.filter((t) => s.area === 'All' || t.area === s.area);
    const cards = list.map((t) => {
      const on = s.sel === t.id;
      return {
        name: t.name, desc: t.desc, mods: t.mods, area: t.area.toUpperCase(), count: t.steps.length, on,
        areaInk: on ? '#C6F432' : '#8A928A',
        bg: on ? 'linear-gradient(180deg, rgba(198,244,50,0.08), rgba(198,244,50,0.02))' : 'linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.015))',
        border: on ? 'rgba(198,244,50,0.55)' : 'rgba(255,255,255,0.08)',
        shadow: on ? '0 0 0 4px rgba(198,244,50,0.08), 0 24px 50px -24px rgba(198,244,50,0.4)' : '0 24px 50px -30px rgba(0,0,0,0.9)',
        dots: t.steps.map((st, i) => ({
          link: i < t.steps.length - 1,
          flex: i < t.steps.length - 1 ? '1' : 'none',
          bg: i === 0 ? 'rgba(198,244,50,0.12)' : 'rgba(255,255,255,0.04)',
          line: i === 0 ? 'rgba(198,244,50,0.4)' : 'rgba(255,255,255,0.12)',
          ink: i === 0 ? '#C6F432' : '#8A928A'
        })),
        pick: () => this.setState({ sel: t.id })
      };
    });
    const cur = T.find((t) => t.id === s.sel) || T[0];
    const sel = {
      id: cur.id, name: cur.name, long: cur.long, area: cur.area.toUpperCase(), needs: cur.needs,
      steps: cur.steps.map(([title, mod], i) => ({
        n: String(i + 1).padStart(2, '0'), title, mod,
        bg: i === 0 ? '#C6F432' : '#101214',
        ink: i === 0 ? '#0A0C05' : '#C9D0C7',
        line: i === 0 ? 'rgba(198,244,50,0.6)' : 'rgba(255,255,255,0.12)'
      }))
    };
    const filters = AREAS.map((a) => ({
      label: a, on: s.area === a,
      style: s.area === a ? 'background: #ECEFE9; color: #0A0C05' : 'background: rgba(255,255,255,0.05); color: #C9D0C7; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.10)',
      pick: () => this.setState({ area: a })
    }));
    return { cards, sel, filters };
  }
}
export { T };

export default Component;
