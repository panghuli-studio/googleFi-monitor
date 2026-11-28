import { useEffect, useState } from "react";
import { ExternalLink, LoaderCircle, Plus, Send, Server, TriangleAlert } from "lucide-react";
import { Radio } from "@/components/ui/hosting-radio";
import { RadioGroup } from "@/components/ui/hosting-radio";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { TelegramStep } from "@/components/telegram-step";
import { IconTip } from "@/components/icon-tip";
import { api, ApiError, type AppState } from "@/lib/api";

import { hostingEnvironment } from "./environment";
const officialOrigin = hostingEnvironment.origin;
interface PairRequest {
  code: string;
  verificationUrl: string;
  expiresAt: number;
  intervalSeconds: number;
}
type PairPoll =
  | { status: "pending"; intervalSeconds: number }
  | { status: "approved" | "denied" | "expired" };
const optionClass =
  "has-data-disabled:cursor-not-allowed has-data-disabled:opacity-50 flex cursor-pointer items-center gap-3 rounded-2xl border p-4 has-data-checked:border-primary";
function Choice({
  value,
  children,
  disabled,
}: {
  value: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <Label className={optionClass}>
      <Radio.Root
        disabled={disabled}
        value={value}
        className="flex size-4 shrink-0 items-center justify-center rounded-full border border-input"
      >
        <Radio.Indicator className="size-2 rounded-full bg-primary" />
      </Radio.Root>
      <span className="flex grow flex-col gap-1">{children}</span>
    </Label>
  );
}

export function PluginToolbar({
  state,
  refresh,
  telegramError,
  addAccount,
  notificationRequest,
}: {
  notificationRequest: number;
  state: AppState;
  refresh: () => void;
  telegramError?: string | null;
  addAccount: () => void;
}) {
  const [dialog, setDialog] = useState<
    "hosting" | "hostingOff" | "notify" | "settings" | "off" | null
  >(null);
  const [backend, setBackend] = useState("official");
  const [bot, setBot] = useState("custom");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [pair, setPair] = useState<PairRequest | null>(null);
  const [pairError, setPairError] = useState<string | null>(null);
  const hosted = Boolean(state.hosting?.enabled);
  const backendUrl = state.hosting?.backendUrl ?? officialOrigin;
  const backendTone = state.hosting?.error
    ? "bg-(--bad-bg) text-(--bad)"
    : state.hosting?.snapshot?.accounts.some((a) => a.loginOk === false)
      ? "bg-(--warn-bg) text-(--warn)"
      : "bg-(--ok-bg) text-(--ok)";
  useEffect(() => {
    if (notificationRequest)
      setDialog(state.telegram.configured ? "settings" : "notify");
  }, [notificationRequest, state.telegram.configured]);
  useEffect(() => {
    if (!pair) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await api<PairPoll>("/api/browser/hosting/pair");
        if (stopped) return;
        if (result.status === "pending") {
          timer = setTimeout(() => void poll(), result.intervalSeconds * 1000);
          return;
        }
        setPair(null);
        if (result.status === "approved") {
          toast.success("托管已开启");
          setDialog(null);
          refresh();
        } else setPairError(result.status === "denied" ? "已在网页上拒绝这次连接" : "连接请求已过期，请重新连接");
      } catch (error) {
        if (stopped) return;
        setPair(null);
        setPairError(error instanceof Error ? error.message : String(error));
        refresh();
      }
    };
    timer = setTimeout(() => void poll(), 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pair, refresh]);
  const closeDialog = () => {
    if (pair) void api("/api/browser/hosting/pair", { method: "DELETE" }).catch(() => undefined);
    setPair(null);
    setPairError(null);
    setDialog(null);
    setToken("");
  };
  const connect = async () => {
    setBusy(true);
    setPairError(null);
    try {
      setPair(await api<PairRequest>("/api/browser/hosting/pair", { method: "POST" }));
    } catch (error) {
      setPairError(error instanceof ApiError || error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const leaveHosting = async () => {
    setBusy(true);
    try {
      await api("/api/browser/hosting", { method: "PUT", body: { enabled: false } });
      setDialog(null);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const mainConnected = state.contacts.some(
    (contact) => contact.isMain && contact.connected,
  );
  const direct =
    (state.telegram as typeof state.telegram & { transport?: string })
      .transport === "direct";
  const save = async () => {
    setBusy(true);
    try {
      if (dialog === "off")
        await api("/api/telegram/enabled", {
          method: "PUT",
          body: { enabled: false },
        });
      else {
        if (token.trim())
          await api("/api/telegram/token", {
            method: "PUT",
            body: { token: token.trim() },
          });
        await api("/api/telegram/enabled", {
          method: "PUT",
          body: { enabled: true },
        });
      }
      setToken("");
      setDialog(null);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Label className="flex items-center gap-2 text-[0.8125rem] font-normal">
            <IconTip
              id={hosted ? "host_sw_on" : "host_sw_off"}
              label="托管"
              render={
                <Switch
                  checked={hosted}
                  onCheckedChange={() => {
                    setPair(null);
                    setPairError(null);
                    setDialog(hosted ? "hostingOff" : "hosting");
                  }}
                />
              }
            />
            托管
          </Label>
          {hosted && (
            <Button
              variant="ghost"
              size="sm"
              className={backendTone}
              render={<a href={backendUrl} target="_blank" rel="noreferrer" />}
            >
              <Server className="size-4" />
              {new URL(backendUrl).host}
              <ExternalLink className="size-3.5" />
            </Button>
          )}
          {!hosted && <div className="flex items-center gap-2">
            <Label className="flex items-center gap-2 text-[0.8125rem] font-normal">
              <IconTip
                id={
                  state.telegram.enabled && state.telegram.configured
                    ? "notify_on"
                    : "notify_off"
                }
                label="通知"
                render={
                  <Switch
                    checked={
                      state.telegram.enabled && state.telegram.configured
                    }
                    onCheckedChange={() =>
                      setDialog(
                        state.telegram.enabled && state.telegram.configured
                          ? "off"
                          : "notify",
                      )
                    }
                  />
                }
              />
              通知
            </Label>
            {state.telegram.enabled && state.telegram.configured && (
              <IconTip
                id={telegramError ? "tg_error" : mainConnected ? "tg_ok" : "tg_pending"}
                label={null}
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className={
                      telegramError
                        ? "bg-(--bad-bg) text-(--bad)"
                        : !state.telegram.configured || !mainConnected
                          ? "bg-(--warn-bg) text-(--warn)"
                          : "bg-(--ok-bg) text-(--ok)"
                    }
                    onClick={() => {
                      if (mainConnected && !telegramError) {
                        void api("/api/telegram/test", {
                          method: "POST",
                          body: {
                            contactKey: state.contacts.find(
                              (contact) => contact.isMain,
                            )?.key,
                          },
                        }).then(
                          () => toast.success("测试消息已提交发送"),
                          (error) =>
                            toast.error(
                              error instanceof Error
                                ? error.message
                                : String(error),
                            ),
                        );
                      } else setDialog("settings");
                    }}
                  />
                }
              >
                <Send className="size-4" />
                {state.telegram.botUsername
                  ? `@${state.telegram.botUsername}`
                  : "连接机器人"}
              </IconTip>
            )}
          </div>}
        </div>
        {!hosted && (
          <Button
            variant="outline"
            className="h-10 rounded-[14px] px-4 text-[0.9375rem]"
            disabled={state.accounts.length >= 5}
            onClick={addAccount}
          >
            <Plus />
            添加 Fi 账号
          </Button>
        )}
      </div>
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
      >
        <DialogContent
          showCloseButton={dialog === "settings"}
          className="rounded-[20px] sm:max-w-sm"
        >
          <DialogHeader>
            <DialogTitle>
              {dialog === "hosting"
                ? "开启托管"
                : dialog === "hostingOff"
                  ? "关闭托管？"
                  : dialog === "off"
                  ? "关闭通知"
                  : dialog === "settings"
                    ? "通知设置"
                    : "开启通知"}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {dialog === "hosting" || dialog === "hostingOff" ? "连接官方托管后台" : "配置 Telegram 通知"}
            </DialogDescription>
          </DialogHeader>
          {dialog === "hosting" ? (
            pair ? (
              <>
                <div className="flex flex-col gap-1">
                  <span className="text-sm text-muted-foreground">插件上显示的代码</span>
                  <span
                    aria-label={`核对码 ${pair.code}`}
                    className="font-mono text-3xl font-semibold tracking-[0.3em]"
                  >
                    {pair.code}
                  </span>
                </div>
                <p
                  role="status"
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <LoaderCircle className="size-4 animate-spin" />
                  在打开的网页里点「连接」，代码一致即可
                </p>
                <DialogFooter className="sm:justify-between">
                  <a
                    className="self-center text-sm text-primary underline"
                    href={pair.verificationUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    重新打开网页
                  </a>
                  <Button variant="outline" onClick={closeDialog}>
                    取消
                  </Button>
                </DialogFooter>
              </>
            ) : (
              <>
                <RadioGroup
                  value={backend}
                  onValueChange={(v) => setBackend(String(v))}
                  aria-label="托管后台"
                  className="grid gap-2"
                >
                  <Choice value="official">
                    <b>官方后台</b>
                    <small className="text-muted-foreground">
                      {new URL(officialOrigin).host}
                    </small>
                  </Choice>
                </RadioGroup>
                {pairError && (
                  <p
                    role="alert"
                    className="flex items-center gap-1 text-sm text-destructive"
                  >
                    <TriangleAlert className="size-4 shrink-0" />
                    {pairError}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  开启后由后台采集用量，用量与联系人管理在网页版进行。插件只显示后台的数据，后台连不上时显示最近一次同步的内容。
                </p>
                <DialogFooter>
                  <Button variant="outline" onClick={closeDialog}>
                    取消
                  </Button>
                  <Button disabled={busy} onClick={() => void connect()}>
                    连接
                  </Button>
                </DialogFooter>
              </>
            )
          ) : dialog === "hostingOff" ? (
            <>
              <p className="text-sm text-muted-foreground">
                插件恢复本机采集，后台的数据不会删除。
              </p>
              <DialogFooter>
                <Button variant="outline" onClick={closeDialog}>
                  取消
                </Button>
                <Button disabled={busy} onClick={() => void leaveHosting()}>
                  关闭托管
                </Button>
              </DialogFooter>
            </>
          ) : dialog === "off" ? (
            <>
              <p className="text-sm text-muted-foreground">
                不再发送任何 Telegram 提醒，联系人和设置都保留。
              </p>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)}>
                  取消
                </Button>
                <Button disabled={!direct || busy} onClick={() => void save()}>
                  关闭通知
                </Button>
              </DialogFooter>
            </>
          ) : dialog === "settings" ? (
            <TelegramStep
              state={state}
              refresh={refresh}
              onReplace={() => setDialog("notify")}
            />
          ) : (
            <>
              <RadioGroup
                value={bot}
                onValueChange={(v) => setBot(String(v))}
                aria-label="通知机器人"
                className="grid gap-2"
              >
                <Choice value="official" disabled>
                  <b>官方机器人</b>
                  <small className="text-muted-foreground">
                    仅开启托管后可用
                  </small>
                </Choice>
                <Choice value="custom">
                  <b>我的机器人</b>
                  {bot === "custom" && (
                    <span className="flex flex-wrap items-center gap-2">
                      <Input
                        className="min-w-0 flex-1"
                        type="password"
                        aria-label="机器人 token"
                        placeholder="123456:ABC…"
                        spellCheck={false}
                        autoComplete="off"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                      />
                      <a
                        className="text-sm text-primary underline"
                        href="https://t.me/BotFather"
                        target="_blank"
                        rel="noreferrer"
                      >
                        在 BotFather 创建 ↗
                      </a>
                    </span>
                  )}
                </Choice>
              </RadioGroup>
              <p className="text-sm text-muted-foreground">
                开启后，用量达到提醒阈值或限额时，通过这个机器人通知联系人。
              </p>
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)}>
                  取消
                </Button>
                <Button
                  disabled={
                    !direct ||
                    bot !== "custom" ||
                    busy ||
                    (!token.trim() && !state.telegram.configured)
                  }
                  onClick={() => void save()}
                >
                  开启
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
