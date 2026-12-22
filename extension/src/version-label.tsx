import { browser } from "wxt/browser";
import { useTranslation } from "@/lib/i18n";
import type { AppState } from "@/lib/api";

export function VersionLabel({ environment, prefix = "" }: { environment: AppState["environment"]; prefix?: string }) {
  const { t } = useTranslation();
  return <>{prefix}{browser.runtime.getManifest().version}{environment?.environment === "test" ? ` · ${t("environment.test")}` : ""}</>;
}
