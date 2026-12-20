import { PrismaClient } from "@prisma/client";
// 启动即校验数据目录（Windows 下非 ASCII 路径会让 PostgreSQL 乱码）
import "./config.ts";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
