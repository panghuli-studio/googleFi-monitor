import type { BuildEnvironment } from "./environment.ts";

export const environmentDatabaseKey = (environment: BuildEnvironment["environment"]) => `monitor-database:${environment}`;
