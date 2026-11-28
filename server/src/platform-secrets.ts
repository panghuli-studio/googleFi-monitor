import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { DB } from "./db.ts";
import { configureSecretSettings } from "./store.ts";

export function protectTenantSettings(db: DB, master: Uint8Array, environment: string, tenantId: string) {
  if (master.byteLength !== 32) throw new Error("DATA_ENCRYPTION_KEY 必须是 32 字节的 Base64 密钥");
  const key = Buffer.from(hkdfSync("sha256", master, environment, `googlefi:${tenantId}`, 32));
  configureSecretSettings(db, {
    seal(value, setting) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(`${tenantId}:${setting}`));
      const data = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return `enc:v1:${Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64")}`;
    },
    open(value, setting) {
      if (!value.startsWith("enc:v1:")) throw new Error("托管凭据未加密，已拒绝读取");
      const data = Buffer.from(value.slice(7), "base64");
      const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
      decipher.setAAD(Buffer.from(`${tenantId}:${setting}`));
      decipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
    },
  });
}
