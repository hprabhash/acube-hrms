/* global process */
/** @type {import('next').NextConfig} */
// Z-55: the container build (ops/docker/web.Dockerfile) asks for Next.js's standalone output;
// local builds are unchanged.
// The development indicator is off: the page's security policy blocks its styles, which left an empty
// grey box under every page in `next dev`. Compile errors still show. Builds have no such indicator.
const nextConfig = { devIndicators: false, ...(process.env.ACUBE_NEXT_STANDALONE === "1" ? { output: "standalone" } : {}) };

export default nextConfig;
