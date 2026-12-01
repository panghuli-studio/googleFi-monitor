import { APP_VERSION } from "@/lib/links";
import { useTranslation } from "@/lib/i18n";
import type { AppState } from "@/lib/api";

/** The version, plus an environment tag only for test builds: the production build matches the mockup and shows the version alone. */
export function VersionLabel({ environment, prefix = "" }: { environment: AppState["environment"]; prefix?: string }) {
  const { t } = useTranslation();
  return <>{prefix}{APP_VERSION}{environment?.environment === "test" ? ` · ${t("environment.test")}` : ""}</>;
}
