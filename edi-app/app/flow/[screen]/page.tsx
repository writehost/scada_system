import { notFound } from "next/navigation"
import { FlowScreen, type ScreenName } from "@/components/flow/screen"
import { designs } from "../designs"

export const dynamicParams = false
export function generateStaticParams() { return Object.keys(designs).filter((screen) => screen !== "overview").map((screen) => ({ screen })) }
export async function generateMetadata({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params
  return { title: screen.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join(" ") }
}
export default async function FlowPage({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params
  if (!Object.hasOwn(designs, screen)) notFound()
  return <FlowScreen key={screen} screen={screen as ScreenName} design={designs[screen as ScreenName]} />
}
