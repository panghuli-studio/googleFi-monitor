import { browser } from "wxt/browser";
import { ApiError, setApiTransport } from "@/lib/api";
import { i18n } from "@/lib/i18n";

export function connectBackground() {
  setApiTransport(async (path, init) => {
    const response = await browser.runtime.sendMessage({ type: "monitor:request", path, method: init?.method, body: init?.body });
    if (!response) throw new ApiError(i18n.t("transport.noResponse"));
    if (response.status >= 400) throw new ApiError(response.data?.error ?? i18n.t("transport.failed"), response.data?.fields, response.status);

    return response.data;
  }, "extension");
}
