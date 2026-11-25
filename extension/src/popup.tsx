import { useState } from "react";
import { browser } from "wxt/browser";
import { RefreshCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { StatusBadge } from "@/components/status-badge";
import { UsageBar } from "@/components/usage-bar";
import { api, fmtAgo, useAppState, type AppState, type CardView } from "@/lib/api";
import { useTheme } from "./theme";

const openOptions = (hash = "") => void browser.tabs.create({ url: `${browser.runtime.getURL("/options.html")}${hash}` });

/** The one action the popup offers, chosen from what is missing. */
function primaryAction(state: AppState) {
  if (!state.accounts.some((account) => account.loginOk === true)) return { label: "连接 Google Fi", run: () => openOptions("#connect") };
  if (state.cards.length === 0) return { label: "扫描卡片", run: () => openOptions("#scan") };
  return null;
}

function CardRow({ card }: { card: CardView }) {
  return (
    <div className="popup-card-row flex flex-col gap-1.5 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-sm font-medium">{card.displayName}</span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-xs tabular-nums text-muted-foreground">{card.usageGb === null ? "—" : card.usageGb.toFixed(2)} / {card.limitGb} GB</span>
          {card.status !== "ok" && <StatusBadge status={card.status} />}
        </span>
      </div>
      <UsageBar percent={card.percent} warningPercent={card.warningPercent} label={`${card.displayName} 用量`} />
    </div>
  );
}

export function Popup() {
  const { data: state, error, mutate } = useAppState();
  const [theme] = useTheme();
  const [busy, setBusy] = useState(false);
  const collect = async () => {
    setBusy(true);
    try {
      const result = await api<{ ok: boolean; error?: string }>("/api/collect", { method: "POST" });
      if (result.ok) toast.success("用量已更新");
      else toast.error(result.error ?? "采集失败");
      await mutate();
    } catch (err) { toast.error(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  const action = state ? primaryAction(state) : null;
  const groups = state ? (state.accounts.length ? state.accounts.map((a) => ({ id: a.id, cards: state.cards.filter((c) => c.accountId === a.id) })) : [{ id: "none", cards: state.cards }]) : [];
  return <main className="popup-shell">
    <Toaster theme={theme} />
    <header className="mb-3 flex items-center justify-between">
      <h1 className="text-base font-semibold">Google Fi Monitor</h1>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" aria-label="立即更新" disabled={busy || !!action || !state} onClick={() => void collect()}><RefreshCw className={busy ? "animate-spin" : ""} /></Button>
        <Button variant="ghost" size="icon" aria-label="打开设置页" onClick={() => openOptions()}><Settings2 /></Button>
      </div>
    </header>
    {!state ? <div role="status">{error ? <><p className="text-sm text-destructive">{error.message}</p><Button variant="outline" className="mt-3" onClick={() => void mutate()}>重试</Button></> : <><Skeleton className="h-28 w-full" /><span className="sr-only">正在加载</span></>}</div> : <>
      {state.incidents.length > 0 && <p role="alert" className="mb-3 text-sm text-destructive">{state.incidents[0].title}{state.incidents.length > 1 ? `等 ${state.incidents.length} 项` : ""}</p>}
      {!state.readiness.ready && !action && <p className="mb-3 text-sm text-muted-foreground">还差：{state.readiness.missing.join("；")}</p>}
      {groups.some((g) => g.cards.length) && <section className="popup-group max-h-[26rem] overflow-y-auto" aria-label="卡片用量" tabIndex={0}>
        {groups.map((g) => g.cards.length > 0 && <div key={g.id}>{g.cards.map((card) => <CardRow key={card.id} card={card} />)}{groups.length > 1 && <div className="popup-account-gap" />}</div>)}
      </section>}
      {action && <Button className="mt-3 h-11 w-full rounded-xl" onClick={action.run}>{action.label}</Button>}
      <p className="mt-3 text-xs text-muted-foreground">更新于 {fmtAgo(state.lastSuccessAt, state.now)}</p>
    </>}
  </main>;
}
