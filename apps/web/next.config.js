/* global process */
/** @type {import('next').NextConfig} */
// Z-55: the container build (ops/docker/web.Dockerfile) asks for Next.js's standalone output;
// local builds are unchanged.
const nextConfig = process.env.ACUBE_NEXT_STANDALONE === "1" ? { output: "standalone" } : {};

export default nextConfig;
