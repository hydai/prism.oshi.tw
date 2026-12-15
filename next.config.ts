import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  // Keep AGENTS.md hand-written. Next.js 16.5 manages rules and upgrade reminders separately.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
