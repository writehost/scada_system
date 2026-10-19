import { notFound } from "next/navigation"
import { FlowPlatform } from "@/components/flow/platform"
const screens=["projects","builder","integrations","templates","runtime","cloud","mobile-runtime","mobile-alerts","mobile-control"]
export const dynamicParams=false
export function generateStaticParams(){return screens.map(screen=>({screen}))}
export async function generateMetadata({params}:{params:Promise<{screen:string}>}){const {screen}=await params;return {title:screen.replaceAll("-"," ")}}
export default async function FlowPage({params}:{params:Promise<{screen:string}>}){const {screen}=await params;if(!screens.includes(screen))notFound();return <FlowPlatform page={screen}/>}
