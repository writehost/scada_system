import type { Metadata } from "next"
import "./flow.css"

export const metadata: Metadata = {
  title: { default: "SCADA Flow | SCADA SYSTEM", template: "%s · SCADA Flow" },
  description: "Visual orchestration for industrial operations. Interactive SCADA Flow demo workspace.",
}
export default function FlowLayout({ children }: { children: React.ReactNode }) { return children }
