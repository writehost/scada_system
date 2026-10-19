import { DCLogic } from "../model.js";
const NW = 196, NH = 80, STAGE_W = 904, STAGE_H = 620;
const LIME = '#C6F432', AMBER = '#F5B841', CORAL = '#FF7A66', MUTED = '#6F776F';
const ICON = {
  trigger: 'M13 2 4 14h7l-1 8 9-12h-7z',
  device: 'M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4M7 12h10',
  code: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2',
  logic: 'M6 3v6a4 4 0 0 0 4 4h8M6 9v12M15 10l3 3-3 3',
  warehouse: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  printer: 'M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z',
  api: 'M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14',
  plc: 'M6 6h12v12H6zM9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4',
  notify: 'M21 4 3 11l6 2 2 6 3-4 5 4zM9 13l12-9',
  production: 'M3 21V10l6 4V10l6 4V6l6 3v12z',
  report: 'M5 3h10l4 4v14H5zM9 13h6M9 17h6'
};
const NODES = [
  { id: 'n1', icon: 'trigger', kicker: 'TRIGGER · WMS', title: 'Pallet received', sub: 'wms.receiving.pallet', status: 'run', trigger: true, x: 12, y: 96,
    fields: [['Source', 'WMS · Plant 01 · Dock 2'], ['Event', 'receiving.pallet.created'], ['Filter', 'warehouse = FG-1'], ['Concurrency', '8 parallel runs']],
    last: '12:41:06.882', payload: '{\n  "sscc": "046071230000184522",\n  "dock": "D2",\n  "items": 48\n}' },
  { id: 'n2', icon: 'device', kicker: 'DEVICE · SCANNER', title: 'TSD-14 scan', sub: 'sscc + datamatrix', status: 'run', trigger: true, x: 12, y: 300,
    fields: [['Device', 'TSD-14 · Zebra MC3300'], ['Gateway', 'edge-gw-02 · Line 2'], ['Symbologies', 'GS1-128, DataMatrix'], ['Debounce', '300 ms']],
    last: '12:41:06.410', payload: '{\n  "device": "TSD-14",\n  "code": "0104607123…",\n  "rssi": -54\n}' },
  { id: 'n3', icon: 'code', kicker: 'CODE ANALYZER', title: 'Verify DataMatrix', sub: 'gs1 · crypto-tail', status: 'run', x: 242, y: 198,
    fields: [['Ruleset', 'GS1 DataMatrix · marking v3'], ['Checks', 'Structure, GTIN, crypto tail'], ['Timeout', '1 500 ms'], ['On failure', 'Route to reject output']],
    last: '12:41:06.951', payload: '{\n  "valid": true,\n  "gtin": "04607123000018",\n  "grade": "A"\n}' },
  { id: 'n4', icon: 'logic', kicker: 'LOGIC · SWITCH', title: 'Code valid?', sub: 'valid · reject', status: 'run', isSwitch: true, x: 472, y: 198,
    fields: [['Property', 'msg.payload.valid'], ['Rule 1 · valid', '== true  →  output 1'], ['Rule 2 · reject', 'otherwise  →  output 2'], ['Mode', 'Stop after first match']],
    last: '12:41:06.955', payload: '{\n  "route": "valid",\n  "matched": 1\n}' },
  { id: 'n5', icon: 'warehouse', kicker: 'WMS · PLACEMENT', title: 'Assign FIFO cell', sub: 'zone A · shelf-life ≥ 60%', status: 'run', x: 702, y: 24,
    fields: [['Strategy', 'FEFO, then FIFO'], ['Zone', 'A · ambient racks'], ['Min shelf-life', '60 % remaining'], ['Fallback', 'Buffer zone B-00']],
    last: '12:41:07.031', payload: '{\n  "cell": "A-12-03",\n  "expires": "2027-04-02"\n}' },
  { id: 'n6', icon: 'printer', kicker: 'PRINTER · ZT411', title: 'Print SSCC label', sub: 'offline · retrying 2/5', status: 'error', x: 702, y: 140,
    fields: [['Printer', 'ZT411 · Dock 2 · 192.168.12.40'], ['Template', 'SSCC pallet 100×150'], ['Retry policy', '5 × exponential, 2 s base'], ['On exhaust', 'Notify maintenance']],
    last: '12:41:07.044', payload: '{\n  "error": "ECONNREFUSED",\n  "attempt": 2,\n  "next": "4 s"\n}' },
  { id: 'n7', icon: 'api', kicker: 'WEBHOOK · ERP', title: 'POST goods receipt', sub: 'erp/receipts · 201', status: 'run', x: 702, y: 256,
    fields: [['Method', 'POST'], ['Endpoint', '{{ERP_URL}}/receipts'], ['Auth', 'Vault secret · erp-prod'], ['Idempotency', 'sscc + dock']],
    last: '12:41:07.180', payload: '{\n  "status": 201,\n  "doc": "GR-2026-104882"\n}' },
  { id: 'n8', icon: 'plc', kicker: 'PLC · LINE 2', title: 'Divert to reject', sub: 'S7-1500 · DB12.DBX4.0', status: 'run', x: 702, y: 400,
    fields: [['Controller', 'Siemens S7-1500 · Line 2'], ['Tag', 'DB12.DBX4.0 (bool)'], ['Write', 'true for 1 200 ms'], ['Interlock', 'Conveyor speed < 0.8 m/s']],
    last: '12:39:52.204', payload: '{\n  "tag": "DB12.DBX4.0",\n  "value": true\n}' },
  { id: 'n9', icon: 'notify', kicker: 'TELEGRAM', title: 'Notify shift lead', sub: '#line-2-quality', status: 'run', x: 702, y: 516,
    fields: [['Channel', 'Telegram · #line-2-quality'], ['Template', 'Reject · {{gtin}} · {{reason}}'], ['Throttle', '1 per 5 min per GTIN'], ['Escalate', 'After 3 rejects / 15 min']],
    last: '12:39:52.611', payload: '{\n  "sent": true,\n  "chat": "-100481…"\n}' }
];
const WIRES = [
  ['w1', 'n1', 'n3', 'out'], ['w2', 'n2', 'n3', 'out'], ['w3', 'n3', 'n4', 'out'],
  ['w4', 'n4', 'n5', 'o1'], ['w5', 'n4', 'n6', 'o1'], ['w6', 'n4', 'n7', 'o1'],
  ['w7', 'n4', 'n8', 'o2'], ['w8', 'n4', 'n9', 'o2']
];
const CATS = [
  { key: 'trigger', label: 'Triggers', icon: ICON.trigger, blocks: [['Pallet received', 'wms.receiving'], ['Truck at gate', 'yms.gate'], ['Schedule', 'core.cron'], ['Webhook in', 'http.in'], ['PLC tag change', 'plc.tag']] },
  { key: 'device', label: 'Devices', icon: ICON.device, blocks: [['Scanner read', 'dev.scanner'], ['Label printer', 'dev.printer'], ['Camera frame', 'dev.camera'], ['Scale weight', 'dev.scale'], ['Andon light', 'dev.andon']] },
  { key: 'warehouse', label: 'Warehouse', icon: ICON.warehouse, blocks: [['Assign cell (FEFO / FIFO)', 'wms.place'], ['Move pallet', 'wms.move'], ['Check shelf-life', 'wms.expiry'], ['Reserve stock', 'wms.reserve']] },
  { key: 'production', label: 'Production', icon: ICON.production, blocks: [['Line event', 'aps.line'], ['Re-plan order', 'aps.replan'], ['OEE window', 'aps.oee'], ['Verify code', 'code.verify']] },
  { key: 'logic', label: 'Logic', icon: ICON.logic, blocks: [['Switch', 'core.switch'], ['Filter', 'core.filter'], ['Delay / debounce', 'core.delay'], ['Join', 'core.join'], ['Function', 'core.fn']] },
  { key: 'notify', label: 'Notifications', icon: ICON.notify, blocks: [['Telegram', 'notify.tg'], ['Email', 'notify.mail'], ['SMS', 'notify.sms']] },
  { key: 'api', label: 'API / Webhooks', icon: ICON.api, blocks: [['HTTP request', 'http.req'], ['Webhook out', 'http.out'], ['ERP document', 'erp.doc'], ['MQTT publish', 'mqtt.pub']] },
  { key: 'report', label: 'Reports', icon: ICON.report, blocks: [['Shift report', 'rpt.shift'], ['Export CSV', 'rpt.csv'], ['Dashboard tile', 'rpt.tile']] }
];
const LOGS = [
  ['12:41:07.180', 'INFO', 'POST goods receipt', '201 Created · GR-2026-104882 · 136 ms'],
  ['12:41:07.044', 'ERROR', 'Print SSCC label', 'ECONNREFUSED 192.168.12.40:9100 · retry 2/5 in 4 s'],
  ['12:41:07.031', 'INFO', 'Assign FIFO cell', 'A-12-03 · expires 2027-04-02 · FEFO rank 1'],
  ['12:41:06.955', 'DEBUG', 'Code valid?', 'route → valid (rule 1)'],
  ['12:41:06.951', 'INFO', 'Verify DataMatrix', 'GTIN 04607123000018 · grade A · 69 ms'],
  ['12:41:06.882', 'INFO', 'Pallet received', 'SSCC 046071230000184522 · dock D2 · 48 items'],
  ['12:39:52.611', 'WARN', 'Notify shift lead', 'Reject routed · crypto tail mismatch · sent to #line-2-quality']
];
const LVL = { INFO: '#C6F432', ERROR: '#FF7A66', WARN: '#F5B841', DEBUG: '#8A928A' };

class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.nodes = NODES.map(n => ({...n})); this.wires = WIRES.map(w => [...w]);
    const pos = {};
    const enabled = {};
    this.nodes.forEach((n) => { pos[n.id] = { x: n.x, y: n.y }; enabled[n.id] = true; });
    this.state = { pos, enabled, selected: 'n4', running: true, drawer: true, cat: 'warehouse', env: 'production', query: '', fieldEdits: {}, extraLogs: [] };
    this.drag = null;
  }

  loadTemplate(template) {
    const points = [[12,96],[240,196],[468,196],[702,96],[702,400]];
    this.nodes = template.steps.map(([title, block], i) => ({
      ...NODES[i], id: 'n' + (i + 1), title, kicker: block.toUpperCase(), sub: block,
      status: 'run', trigger: i === 0, isSwitch: false,
      fields: [['Block',block],['Template',template.name],['Mode','Local demo']],
      x: points[i][0], y: points[i][1], payload: JSON.stringify({demo:true, block}, null, 2),
      icon: block.startsWith('notify') ? 'notify' : block.startsWith('code') ? 'code' : block.startsWith('plc') ? 'plc' : block.includes('printer') ? 'printer' : block.startsWith('wms') ? 'warehouse' : 'logic'
    }));
    this.wires = this.nodes.slice(1).map((n,i) => ['w' + (i + 1), this.nodes[i].id, n.id, 'out']);
    const pos = {}, enabled = {};
    this.nodes.forEach(n => { pos[n.id] = {x:n.x,y:n.y}; enabled[n.id] = true; });
    this.setState({pos,enabled,selected:'n1',fieldEdits:{},name:template.name});
  }
  status(n) {
    if (!this.state.running || !this.state.enabled[n.id]) return 'paused';
    return n.status;
  }

  bez(x1, y1, x2, y2) {
    const dx = Math.max(36, Math.abs(x2 - x1) * 0.5);
    return 'M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2;
  }

  moveTo(id, x, y) {
    const cx = Math.round(Math.min(Math.max(x, 8), STAGE_W - NW - 4) / 4) * 4;
    const cy = Math.round(Math.min(Math.max(y, 8), STAGE_H - NH - 8) / 4) * 4;
    this.setState({ pos: Object.assign({}, this.state.pos, { [id]: { x: cx, y: cy } }) });
  }

  renderVals() {
    const s = this.state;
    const byId = {};
    this.nodes.forEach((n) => { byId[n.id] = n; });

    const nodes = this.nodes.map((n) => {
      const p = s.pos[n.id];
      const st = this.status(n);
      const sel = s.selected === n.id;
      const dot = st === 'run' ? LIME : st === 'error' ? CORAL : MUTED;
      const accent = n.trigger ? LIME : st === 'error' ? CORAL : '#DCE2D9';
      return {
        id: n.id, x: p.x, y: p.y, kicker: n.kicker, title: n.title, icon: ICON[n.icon],
        sub: st === 'paused' && n.status !== 'error' ? 'paused' : n.sub,
        subInk: st === 'error' ? CORAL : '#8A928A',
        aria: n.title + ', ' + n.kicker.toLowerCase() + ', ' + (st === 'run' ? 'running' : st),
        selected: sel, isSwitch: !!n.isSwitch, hasOut: !n.isSwitch && !['n5', 'n6', 'n7', 'n8', 'n9'].includes(n.id),
        dot,
        ink: accent,
        chip: n.trigger ? 'rgba(198,244,50,0.10)' : st === 'error' ? 'rgba(255,122,102,0.10)' : 'rgba(255,255,255,0.04)',
        chipLine: n.trigger ? 'rgba(198,244,50,0.28)' : st === 'error' ? 'rgba(255,122,102,0.3)' : 'rgba(255,255,255,0.10)',
        border: sel ? 'rgba(198,244,50,0.75)' : st === 'error' ? 'rgba(255,122,102,0.45)' : 'rgba(255,255,255,0.09)',
        shadow: sel ? '0 0 0 4px rgba(198,244,50,0.10), 0 18px 40px -16px rgba(198,244,50,0.45)' : '0 16px 34px -20px rgba(0,0,0,0.9)',
        portIn: st === 'paused' ? MUTED : LIME,
        portOut: st === 'paused' ? MUTED : LIME,
        cursor: s.drag === n.id ? 'grabbing' : 'grab',
        down: (e) => {
          if (e.button !== undefined && e.button !== 0) return;
          const el = e.currentTarget;
          try { el.setPointerCapture(e.pointerId); } catch (err) { /* capture unsupported */ }
          const scale = (el.getBoundingClientRect().width / (el.offsetWidth || NW)) || 1;
          this.drag = { id: n.id, sx: e.clientX, sy: e.clientY, ox: p.x, oy: p.y, scale };
          this.setState({ selected: n.id, drag: n.id });
        },
        move: (e) => {
          const d = this.drag;
          if (!d || d.id !== n.id) return;
          this.moveTo(n.id, d.ox + (e.clientX - d.sx) / d.scale, d.oy + (e.clientY - d.sy) / d.scale);
        },
        up: () => { if (this.drag) { this.drag = null; this.setState({ drag: null }); } },
        key: (e) => {
          const step = e.shiftKey ? 32 : 8;
          const dir = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
          if (!dir) return;
          e.preventDefault();
          this.setState({ selected: n.id });
          this.moveTo(n.id, p.x + dir[0], p.y + dir[1]);
        }
      };
    });

    const w = {};
    this.wires.forEach(([key, from, to, port]) => {
      const a = s.pos[from], b = s.pos[to];
      const oy = port === 'o1' ? 27 : port === 'o2' ? 55 : 40;
      const target = byId[to];
      const st = this.status(target);
      let stroke = LIME;
      if (port === 'o2') stroke = AMBER;
      if (st === 'error') stroke = CORAL;
      if (st === 'paused') stroke = 'rgba(255,255,255,0.22)';
      w[key] = {
        d: this.bez(a.x + NW + 1, a.y + oy, b.x - 1, b.y + 40),
        stroke,
        cls: s.running && st !== 'paused' ? 'wire-flow' : ''
      };
    });

    const n = byId[s.selected];
    const st = this.status(n);
    const enabled = s.enabled[n.id];
    const sel = {
      kicker: n.kicker, title: n.title, icon: ICON[n.icon],
      ink: n.trigger ? LIME : n.status === 'error' ? CORAL : '#DCE2D9',
      chip: n.trigger ? 'rgba(198,244,50,0.10)' : n.status === 'error' ? 'rgba(255,122,102,0.10)' : 'rgba(255,255,255,0.04)',
      chipLine: n.trigger ? 'rgba(198,244,50,0.28)' : n.status === 'error' ? 'rgba(255,122,102,0.3)' : 'rgba(255,255,255,0.10)',
      statusLabel: st === 'run' ? 'running' : st,
      statusInk: st === 'run' ? '#0A0C05' : st === 'error' ? '#FFB3A6' : '#C9D0C7',
      statusBg: st === 'run' ? LIME : st === 'error' ? 'rgba(255,122,102,0.14)' : 'rgba(255,255,255,0.08)',
      fields: n.fields.map(([k, original]) => { const v = s.fieldEdits[n.id + ':' + k] ?? original; return ({ k, v, cls: /^[\w.{}]+$/.test(v) || v.includes('==') || v.includes('DB') ? 'mono' : '' }); }),
      last: n.last, payload: n.payload, enabled,
      knobAlign: enabled ? 'flex-end' : 'flex-start',
      trackBg: enabled ? LIME : 'rgba(255,255,255,0.12)',
      knobBg: enabled ? '#0A0C05' : '#C9D0C7',
      toggle: () => this.setState({ enabled: Object.assign({}, s.enabled, { [n.id]: !enabled }) })
    };

    const cats = CATS.map((c) => {
      const active = s.cat === c.key;
      return {
        label: c.label, icon: c.icon, count: c.blocks.length, active,
        style: active ? 'background: rgba(198,244,50,0.07); color: #ECEFE9' : '',
        chip: active ? 'rgba(198,244,50,0.14)' : 'rgba(255,255,255,0.05)',
        ink: active ? LIME : '#C9D0C7',
        blocks: c.blocks.filter(([name, id]) => !s.query || (name + ' ' + id).toLowerCase().includes(s.query.toLowerCase())).map(([name, id]) => ({ name, id })),
        pick: () => this.setState({ cat: active ? null : c.key })
      };
    });

    const ENV = [['dev', 'Dev'], ['staging', 'Staging'], ['production', 'Production']];
    const envs = ENV.map(([key, label]) => ({
      label, on: s.env === key,
      style: s.env === key ? 'background: rgba(255,255,255,0.09); color: #ECEFE9; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.08)' : '',
      pick: () => this.setState({ env: key })
    }));

    return {
      flowName: s.name || 'receiving.line-2', nodes, w, sel, cats, envs,
      envLabel: ENV.find((e) => e[0] === s.env)[1].toLowerCase(),
      running: s.running,
      runLabel: s.running ? 'Running' : 'Paused',
      runColor: s.running ? LIME : MUTED,
      runDotClass: s.running ? 'pulse' : '',
      toggleRun: () => this.setState({ running: !s.running }),
      drawer: s.drawer,
      toggleDrawer: () => this.setState({ drawer: !s.drawer }),
      logs: [...s.extraLogs, ...LOGS].map(([t, lvl, node, msg]) => ({ t, lvl, node, msg, ink: LVL[lvl] }))
    };
  }
}
export { NODES, WIRES };

export default Component;
