import { browser } from "wxt/browser";
import { ApiError, setApiTransport } from "@/lib/api";

export function connectBackground(options: { detectSession?: boolean } = {}) {
  const detect = async () => {
    const response = await browser.runtime.sendMessage({ type: "monitor:request", path: "/api/browser/detect", method: "POST" });
    if (!response || response.status >= 400) throw new ApiError(response?.data?.error ?? "扩展后台没有响应，请重新加载扩展");
  };
  let ready: Promise<void> | undefined;
  setApiTransport(async (path, init) => {
    if (options.detectSession) {
      ready ??= detect();
      try { await ready; } catch (error) { ready = undefined; throw error; }
    }
    const response = await browser.runtime.sendMessage({ type: "monitor:request", path, method: init?.method, body: init?.body });
    if (!response) throw new ApiError("扩展后台没有响应，请重新加载扩展");
    if (response.status >= 400) throw new ApiError(response.data?.error ?? "请求失败", response.data?.fields);
    return response.data;
  }, "extension");
}
