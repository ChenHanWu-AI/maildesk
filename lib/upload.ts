import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export { UPLOAD_DIR } from "./config.ts";
import { UPLOAD_DIR } from "./config.ts";

const ALLOWED = new Map<string, string>([
  ["pdf", "application/pdf"],
  ["doc", "application/msword"],
  ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["xls", "application/vnd.ms-excel"],
  ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ["ppt", "application/vnd.ms-powerpoint"],
  ["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["webp", "image/webp"],
  ["zip", "application/zip"],
  ["txt", "text/plain"],
]);

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 3;

export function safeName(name: string): string {
  return path
    .basename(name)
    .replace(/[^\w.\-\u4e00-\u9fa5]+/g, "_")
    .slice(0, 120);
}

export function mimeFor(filename: string): string | null {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  return ALLOWED.get(ext) ?? null;
}

export interface SavedFile {
  filename: string;
  mime: string;
  size: number;
  sha256: string;
  storageKey: string;
}

export async function saveUpload(file: File): Promise<SavedFile> {
  const filename = safeName(file.name);
  const mime = mimeFor(filename);
  if (!mime) throw new Error(`不支持的文件类型：${filename}`);
  if (file.size > MAX_FILE_BYTES) throw new Error(`文件超过 10MB：${filename}`);

  const buf = Buffer.from(await file.arrayBuffer());
  return saveBuffer(buf, filename);
}

/** 收信附件走这里：已经是 Buffer，不用再过 File */
export async function saveBuffer(buf: Buffer, rawName: string): Promise<SavedFile> {
  const filename = safeName(rawName || "attachment");
  const mime = mimeFor(filename) ?? "application/octet-stream";
  if (mime === "application/octet-stream" && !mimeFor(filename)) {
    throw new Error(`不支持的文件类型：${filename}`);
  }
  if (buf.length > MAX_FILE_BYTES) throw new Error(`文件超过 10MB：${filename}`);

  const sha256 = createHash("sha256").update(buf).digest("hex");
  const now = new Date();
  const dir = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
  const storageKey = `${dir}/${sha256.slice(0, 12)}-${filename}`;
  const full = path.join(UPLOAD_DIR, storageKey);

  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, buf);

  return { filename, mime, size: buf.length, sha256, storageKey };
}

export function absolutePath(storageKey: string): string {
  // 防路径穿越：只允许相对 key
  const safe = storageKey.replace(/\\/g, "/").split("/").filter((p) => p && p !== "..").join("/");
  return path.join(UPLOAD_DIR, safe);
}
