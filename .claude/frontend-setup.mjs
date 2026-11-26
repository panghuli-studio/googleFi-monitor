// 收工钩子用：next dev 没有后端，/api 全部用测试夹具的状态应答，页面才不会因 404 被判有问题。
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const server = (file) => import(pathToFileURL(join(import.meta.dirname, "..", "server", file)).href);
const { buildState } = await server("src/api-core.ts");
const { Service } = await server("src/service.ts");
const { configuredDb } = await server("test/helpers.ts");

const dataDir = await mkdtemp(join(tmpdir(), "fi-frontend-hook-"));
const service = new Service({ db: configuredDb(), dataDir, sender: { async send() {} } });
const state = buildState(service);

export default async (context, { base }) => {
  const origin = new URL(base).origin;
  await context.route("**/api/**", (route) => {
    const { origin: o, pathname } = new URL(route.request().url());
    if (o !== origin) return route.abort();
    return route.fulfill({ json: pathname === "/api/state" ? state : [] });
  });
};
