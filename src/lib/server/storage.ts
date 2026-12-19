import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir } from "./util";

/** Files are content-addressed per org: <dataDir>/files/<orgId>/<sha256>. Originals are immutable. */
function filePath(orgId: string, sha256: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(orgId) || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error("bad storage key");
  return path.join(dataDir(), "files", orgId, sha256);
}

export function sha256Of(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export function storeFile(orgId: string, buf: Buffer): { sha256: string; size: number } {
  const sha256 = sha256Of(buf);
  const p = filePath(orgId, sha256);
  if (!fs.existsSync(p)) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, p);
  }
  return { sha256, size: buf.length };
}

export function readStoredFile(orgId: string, sha256: string): Buffer | null {
  const p = filePath(orgId, sha256);
  try {
    return fs.readFileSync(p);
  } catch {
    return null;
  }
}

export function deleteStoredFile(orgId: string, sha256: string): void {
  try {
    fs.unlinkSync(filePath(orgId, sha256));
  } catch {
    /* already gone */
  }
}
