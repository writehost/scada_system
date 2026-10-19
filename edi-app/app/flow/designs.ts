import overview from "@/components/flow/generated/overview.json"
import builder from "@/components/flow/generated/builder.json"
import integrations from "@/components/flow/generated/integrations.json"
import templates from "@/components/flow/generated/templates.json"
import runtime from "@/components/flow/generated/runtime.json"
import cloud from "@/components/flow/generated/cloud.json"
import mobileRuntime from "@/components/flow/generated/mobile-runtime.json"
import mobileAlerts from "@/components/flow/generated/mobile-alerts.json"
import mobileControl from "@/components/flow/generated/mobile-control.json"
import type { Design } from "@/components/flow/render-design"
import type { ScreenName } from "@/components/flow/screen"

export const designs = { overview, builder, integrations, templates, runtime, cloud, "mobile-runtime": mobileRuntime, "mobile-alerts": mobileAlerts, "mobile-control": mobileControl } as Record<ScreenName, Design>
