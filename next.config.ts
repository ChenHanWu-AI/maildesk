import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // standalone 只在 Docker 构建时开启：Windows 本地构建没有符号链接权限，会 EPERM
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  experimental: { cpus: 2 },
  serverExternalPackages: ["@prisma/client", "xlsx"],
};

export default nextConfig;
