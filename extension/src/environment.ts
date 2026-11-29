/** Test and production builds keep separate local databases; neither knows any server address. */
export interface BuildEnvironment {
  environment: "test" | "production";
  label: string;
}
declare const __BUILD_ENVIRONMENT__: BuildEnvironment;
export const buildEnvironment = __BUILD_ENVIRONMENT__;
