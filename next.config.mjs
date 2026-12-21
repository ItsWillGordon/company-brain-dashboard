// The app is mounted under /app. Environment variables are read at run time
// only, so nothing secret is needed to build.

import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

/** @type {import('next').NextConfig} */
const nextConfig = {
  basePath: "/app",
  poweredByHeader: false,
  images: { unoptimized: true },
  typescript: { ignoreBuildErrors: false },
  devIndicators: false,
};

export default nextConfig;

// In "next dev", this gives the app local D1 and KV bindings from wrangler.json,
// stored under .wrangler/. Nothing leaves the machine.
if (process.env.NODE_ENV === "development") {
  await initOpenNextCloudflareForDev();
}
