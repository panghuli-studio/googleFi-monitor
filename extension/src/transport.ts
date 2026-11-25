import { browser } from "wxt/browser";
import { ApiError, setApiTransport } from "@/lib/api";

export function connectBackground() {
  setApiTransport(async (path, init) => {
    const response = await browser.runtime.sendMessage({ type: "monitor:request", path, method: init?.method, body: init?.body });
    if (!response) throw new ApiError("扩展后台没有响应，请重新加载扩展");
    if (response.status >= 400) throw new ApiError(response.data?.error ?? "请求失败", response.data?.fields);
    return response.data;
  }, "extension");
}
