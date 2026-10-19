import Link from "next/link"

export const metadata = { title: "Mobile previews" }
export default function FlowMobile() {
  return <main className="flow-mobile-showcase"><header><Link href="/flow">SCADA SYSTEM / SCADA Flow</Link><span>INTERACTIVE DEMO</span></header>
    <h1>Operations.<br /><i>Within reach.</i></h1><p>Runtime, alerts and control — the same workspace, wherever the shift takes you.</p>
    <nav aria-label="Mobile previews"><Link href="/flow/mobile-runtime">Open runtime</Link><Link href="/flow/mobile-alerts">Open alerts</Link><Link href="/flow/mobile-control">Open control panel</Link></nav>
    <img src="/flow-assets/mobile-reference.png" alt="Approved SCADA Flow mobile runtime, alerts and control panel previews" width="1330" height="924" />
    <p className="flow-mobile-note">Sample data only. Open a screen to acknowledge demo alerts or pause and resume sample flows.</p>
  </main>
}
