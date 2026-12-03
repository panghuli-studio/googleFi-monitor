import { useEffect, useState } from "react";
import { ArrowLeftRight, Check, Copy, ExternalLink, Plus, Server } from "lucide-react";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { NotifySwitch } from "@/components/notify-switch";
import { IconButton, IconTip } from "@/components/icon-tip";
import { api, ApiError, type AppState } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";

interface PairRequest {
  code: string;
  verificationUrl: string;
  expiresAt: number;
  intervalSeconds: number;
}
type PairPoll =
  | { status: "pending"; intervalSeconds: number }
  | { status: "approved" | "denied" | "expired" };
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
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<"hosting" | "hostingOff" | null>(null);
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [pair, setPair] = useState<PairRequest | null>(null);
  const [copied, setCopied] = useState(false);
  const [pairError, setPairError] = useState<string | null>(null);
  const hosted = Boolean(state.hosting?.enabled);
  const backendUrl = state.hosting?.backendUrl ?? "";
  const backendTone = state.hosting?.error
    ? "bg-(--bad-bg) text-(--bad)"
    : state.hosting?.snapshot?.accounts.some((a) => a.loginOk === false)
      ? "bg-(--warn-bg) text-(--warn)"
      : "bg-(--ok-bg) text-(--ok)";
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
          toast.success(t("hosting.on"));
          setDialog(null);
          refresh();
        } else setPairError(result.status === "denied" ? t("hosting.pairDenied") : t("hosting.pairExpired"));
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
    setCopied(false);
    setPairError(null);
    setDialog(null);
  };
  const connect = async () => {
    setBusy(true);
    setCopied(false);
    setPairError(null);
    try {
      setPair(await api<PairRequest>("/api/browser/hosting/pair", { method: "POST", body: { url: address.trim() } }));
    } catch (error) {
      setPairError(error instanceof ApiError || error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  const openHosting = (mode: "hosting" | "hostingOff") => {
    setPair(null);
    setCopied(false);
    setPairError(null);
    setAddress(backendUrl);
    setDialog(mode);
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
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Label className="flex items-center gap-2 text-[0.8125rem] font-normal">
            <IconTip
              id={hosted ? "host_sw_on" : "host_sw_off"}
              label={t("hosting.label")}
              render={
                <Switch
                  checked={hosted}
                  onCheckedChange={() => openHosting(hosted ? "hostingOff" : "hosting")}
                />
              }
            />
            {t("hosting.label")}
          </Label>
          {hosted && backendUrl && (
            <div className="flex items-center gap-1">
              <a
                className={cn(buttonVariants({ variant: "ghost", size: "sm" }), backendTone)}
                href={backendUrl}
                target="_blank"
                rel="noreferrer"
              >
                <Server className="size-4" />
                {new URL(backendUrl).host}
                <ExternalLink className="size-3.5" />
              </a>
              <IconButton tip="hd_change" size="icon" icon={<ArrowLeftRight />} onClick={() => openHosting("hosting")} />
            </div>
          )}
          {!hosted && <NotifySwitch
            state={state}
            refresh={refresh}
            telegramError={telegramError}
            openRequest={notificationRequest}
            on={state.telegram.enabled && state.telegram.configured}
            canManage={(state.telegram as typeof state.telegram & { transport?: string }).transport === "direct"}
            setEnabled={(enabled) => api("/api/telegram/enabled", { method: "PUT", body: { enabled } })}
          />}
        </div>
        {!hosted && (
          <Button
            variant="outline"
            className="h-10 rounded-[14px] px-4 text-[0.9375rem]"
            disabled={state.accounts.length >= 5}
            onClick={addAccount}
          >
            <Plus />
            {t("toolbar.addAccount")}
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
          showCloseButton={false}
          className={pair ? "gap-2 rounded-xl border-0 p-4 sm:max-w-[304px]" : "rounded-[20px] sm:max-w-sm"}
        >
          <DialogHeader className={pair ? "sr-only" : undefined}>
            <DialogTitle>
              {pair ? t("pair.codeLabel") : dialog === "hostingOff" ? t("hosting.offTitle") : hosted ? t("hosting.change") : t("hosting.onTitle")}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t("hosting.connectYours")}
            </DialogDescription>
          </DialogHeader>
          {dialog === "hosting" ? (
            pair ? (
              <>
                <Label className="h-[22.4px] text-sm font-medium leading-[22.4px] text-muted-foreground" htmlFor="hosting-pair-code">{t("pair.codeLabel")}</Label>
                <div className="flex items-center gap-2">
                  <InputGroup className="h-12 min-w-0 flex-1 rounded-lg p-1 pl-3">
                    <InputGroupInput id="hosting-pair-code" readOnly value={pair.code} onFocus={(event) => event.target.select()} className="min-w-0 p-0 text-[28px] font-semibold leading-9 tracking-[.12em] tabular-nums md:text-[28px]" />
                    <InputGroupAddon align="inline-end" className="p-0">
                      <IconButton tip={copied ? "copied" : "copy"} label={copied ? t("common.copied") : t("pair.copyCode")} content={copied ? t("common.copied") : t("pair.copyCode")} icon={copied ? <Check className="text-(--ok)" /> : <Copy className="text-muted-foreground" />} className={cn("size-9 rounded-md", copied && "text-(--ok)")} onClick={() => void navigator.clipboard.writeText(pair.code).then(() => setCopied(true), () => toast.error(t("pair.copyFailed")))} />
                    </InputGroupAddon>
                  </InputGroup>
                  <Button nativeButton={false} render={<a href={pair.verificationUrl} target="_blank" rel="noreferrer" />} className="h-12 shrink-0 rounded-md px-3 text-sm">{t("pair.openWebsite")}</Button>
                </div>
                <span className="sr-only" role="status">{copied ? t("common.copied") : ""}</span>
              </>
            ) : (
              <form
                noValidate
                className="grid gap-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  void connect();
                }}
              >
                <Field data-invalid={Boolean(pairError) || undefined}>
                  <FieldLabel htmlFor="server-address">{t("hosting.address")}</FieldLabel>
                  <Input
                    id="server-address"
                    type="url"
                    inputMode="url"
                    placeholder="https://"
                    spellCheck={false}
                    value={address}
                    aria-invalid={Boolean(pairError) || undefined}
                    aria-describedby={pairError ? "server-address-error" : undefined}
                    onChange={(e) => {
                      setAddress(e.target.value);
                      setPairError(null);
                    }}
                  />
                  {pairError && <FieldError id="server-address-error">{pairError}</FieldError>}
                </Field>
                <p className="text-sm text-muted-foreground">
                  {t("hosting.cost")}
                </p>
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={closeDialog}>
                    {t("common.cancel")}
                  </Button>
                  <Button type="submit" disabled={busy || !address.trim()}>
                    {t("pair.approve")}
                  </Button>
                </DialogFooter>
              </form>
            )
          ) : dialog === "hostingOff" ? (
            <>
              <p className="text-sm text-muted-foreground">
                {t("hosting.extOffBody")}
              </p>
              <DialogFooter>
                <Button variant="outline" onClick={closeDialog}>
                  {t("common.cancel")}
                </Button>
                <Button disabled={busy} onClick={() => void leaveHosting()}>
                  {t("hosting.turnOff")}
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
