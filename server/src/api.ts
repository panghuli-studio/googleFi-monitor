import { serveStatic } from "@hono/node-server/serve-static";
import { createApi, type ApiService, type LoginController } from "./api-core.ts";
export { buildState, type CardStatus, type LoginController } from "./api-core.ts";

export function createApp(svc: ApiService, login: LoginController, metrics: { contentType: string; render(): Promise<string> }, staticRoot: string) {
  const app = createApi(svc, login, metrics);
  app.use("/*", serveStatic({ root: staticRoot }));
  return app;
}
