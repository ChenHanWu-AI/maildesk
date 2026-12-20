import path from "node:path";

/**
 * 数据目录收口：
 * - 设置了 DATA_DIR：pgdata/uploads/backups 全部放在它下面（发行版用这个）
 * - 没设置：沿用开发机现有路径，避免搬数据
 * Windows 下 PostgreSQL 不接受非 ASCII 路径，所以这里提前拦。
 */
export function assertAsciiPath(p: string, label: string): void {
  if (process.platform === "win32" && /[^\x00-\x7F]/.test(p)) {
    throw new Error(
      `${label} 含非 ASCII 字符：${p}。PostgreSQL 在 Windows 下会乱码，请换到纯英文路径，例如 C:\\ProgramData\\MailDesk`,
    );
  }
}

const rawDataDir = process.env.DATA_DIR?.trim() ?? "";
export const DATA_DIR = rawDataDir ? path.resolve(rawDataDir) : "";
if (DATA_DIR) assertAsciiPath(DATA_DIR, "DATA_DIR");

export const UPLOAD_DIR =
  process.env.UPLOAD_DIR ?? (DATA_DIR ? path.join(DATA_DIR, "uploads") : "./uploads");

export const PGDATA =
  process.env.PGDATA ?? (DATA_DIR ? path.join(DATA_DIR, "pgdata") : path.resolve("pgdata"));

export const PGBIN =
  process.env.PG_BIN ?? (DATA_DIR ? path.join(DATA_DIR, "pgsql", "bin") : path.resolve("pgsql/bin"));

export const BACKUP_DIR =
  process.env.BACKUP_DIR ?? (DATA_DIR ? path.join(DATA_DIR, "backups") : path.resolve("backups"));

export const DATA_LAYOUT = {
  dataDir: DATA_DIR || null,
  uploads: UPLOAD_DIR,
  pgdata: PGDATA,
  pgbin: PGBIN,
  backups: BACKUP_DIR,
};
