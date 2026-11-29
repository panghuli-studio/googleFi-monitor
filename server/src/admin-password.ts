import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The deployment decides the password: `ADMIN_PASSWORD`, otherwise a file in the data directory
 * that is generated once. Only someone with access to the server can read either.
 */
export function adminPassword(dataDir: string, fromEnv: string | undefined, log: (message: string) => void): string {
  const file = join(dataDir, "admin-password");
  let password = fromEnv;
  if (!password) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    try {
      writeFileSync(file, `${randomBytes(15).toString("base64url")}\n`, { flag: "wx", mode: 0o600 });
      // The path, never the password: logs get shipped elsewhere.
      log(`已生成管理员密码，在服务器上查看：${file}`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    password = readFileSync(file, "utf8").trim();
  }
  if (password.length < 10 || password.length > 128) throw new Error(`管理员密码需要 10 到 128 个字符（${fromEnv ? "ADMIN_PASSWORD" : file}）`);
  return password;
}
