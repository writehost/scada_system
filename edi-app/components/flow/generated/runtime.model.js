import { DCLogic } from "../model.js";
const RUNS = [620, 540, 480, 455, 470, 690, 1480, 2620, 3210, 3380, 3150, 2980, 2410, 2870, 3290, 3420, 3180, 2890, 2240, 1720, 1310, 1040, 860, 712];

class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.state = { hover: null };
  }

  renderVals() {
    const h = this.state.hover;
    const total = RUNS.reduce((a, b) => a + b, 0);
    const bars = RUNS.map((v, i) => {
      const on = h === i;
      const hour = String(i).padStart(2, '0') + ':00';
      return {
        h: Math.max(1.5, (v / 4000) * 100).toFixed(1),
        fill: on ? '#E4FF8A' : h === null ? '#C6F432' : 'rgba(198,244,50,0.45)',
        glow: on ? '0 0 18px rgba(198,244,50,0.55)' : 'none',
        title: hour + ' · ' + v.toLocaleString('en-US') + ' runs',
        hover: () => this.setState({ hover: i })
      };
    });
    const readout = h === null
      ? { v: total.toLocaleString('en-US').replace(/,/g, ' '), t: 'runs today · hover a bar' }
      : { v: RUNS[h].toLocaleString('en-US').replace(/,/g, ' '), t: String(h).padStart(2, '0') + ':00 – ' + String(h).padStart(2, '0') + ':59 · runs' };
    return { bars, readout, clearHover: () => this.setState({ hover: null }) };
  }
}
export default Component;
