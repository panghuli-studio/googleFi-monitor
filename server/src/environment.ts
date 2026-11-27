import { readFileSync } from "node:fs";
import type { HostingEnvironment } from "./environment-protocol.ts";

export function environmentProfile(name: string): HostingEnvironment {
  const profiles = JSON.parse(readFileSync(new URL("../../config/hosting-environments.json", import.meta.url), "utf8")) as Record<string, HostingEnvironment>;
  if (!Object.hasOwn(profiles, name)) throw new Error("HOSTING_ENVIRONMENT 必须为 test 或 production");
  return profiles[name];
}
