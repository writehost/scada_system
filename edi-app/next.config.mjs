import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.dirname(fileURLToPath(import.meta.url))

/** @type {import('next').NextConfig} */
const nextConfig = {
  skipTrailingSlashRedirect: Boolean(process.env.FLOW_GATEWAY_URL),
  async rewrites() {
    // Local integration tests use the same gateway routes as the production Nginx locations.
    const gateway = process.env.FLOW_GATEWAY_URL
    if (!gateway) return []
    return [{ source: '/flow/editor/:path*', destination: `${gateway}/flow/editor/:path*` }, { source: '/api/flow-runtime/:path*', destination: `${gateway}/api/flow-runtime/:path*` }]
  },
  output: "standalone",
  outputFileTracingRoot: root,
  poweredByHeader: false,
  devIndicators: false,
  serverExternalPackages: ["pg"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      },
    ]
  },
}

export default nextConfig
