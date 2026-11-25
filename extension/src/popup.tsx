import { useState } from "react";
import { browser } from "wxt/browser";
import { ArrowUpRight, ChevronRight, Radio, RefreshCw, Settings2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { api, fmtAgo, fmtDay, useAppState } from "@/lib/api";
import { useTheme } from "./theme";

export function Popup() {
  const { data: state, error, mutate } = useAppState();
  const [theme] = useTheme();
  const [busy, setBusy] = useState(false);
  const settings = () => void browser.runtime.openOptionsPage();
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
  const usage = state?.cards.reduce((sum, card) => sum + (card.usageGb ?? 0), 0) ?? 0;
  return <main className="popup-shell">
    <Toaster theme={theme} />
    <header className="mb-6 flex items-center justify-between"><div className="flex items-center gap-3"><span className="brand-icon flex size-10 items-center justify-center rounded-xl"><Radio className="size-6" /></span><div><h1 className="text-base font-semibold">Google Fi Monitor</h1><p className="text-xs text-muted-foreground">{state?.readiness.ready ? "自动监控已开启" : "配置你的流量提醒"}</p></div></div><Button variant="ghost" size="icon" aria-label="打开设置" onClick={settings}><Settings2 /></Button></header>
    {!state ? <div role="status" className="popup-group">{error ? <><p className="text-sm text-destructive">{error.message}</p><Button variant="outline" className="mt-3" onClick={() => void mutate()}>重试</Button></> : <><Skeleton className="h-28 w-full" /><span className="sr-only">正在加载</span></>}</div> : <>
      <section className="popup-group mb-4" aria-label="本账期用量"><div className="flex items-center justify-between text-sm text-muted-foreground"><span>本账期用量</span><span>{state.cards.length} 张卡</span></div><p className="mt-3 text-4xl font-semibold tabular-nums">{state.lastSuccessAt ? usage.toFixed(2) : "—"}<span className="ml-2 text-base font-normal text-muted-foreground">GB</span></p><p className="mt-2 text-xs text-muted-foreground">{state.cycle ? `${fmtDay(state.cycle.start)} – ${fmtDay(state.cycle.end - 1)}` : "连接账号后显示账期"}</p></section>
      {state.cards.length > 0 && <section className="popup-group mb-4 max-h-56 overflow-y-auto py-1" aria-label="卡片用量" tabIndex={0}>{state.cards.map((card) => <div key={card.id} className="popup-card-row flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{card.displayName}</p><p className="mt-1 text-xs text-muted-foreground">{card.role === "main" ? "主卡" : "副卡"} · 限额 {card.limitGb} GB{card.stale ? " · 数据已过期" : ""}</p></div><span className={`shrink-0 text-sm font-medium tabular-nums ${card.status === "warning" || card.status === "action" ? "text-destructive" : ""}`}>{card.usageGb === null ? "暂无数据" : `${card.usageGb.toFixed(2)} GB`}</span></div>)}</section>}
      {!state.readiness.ready && <p className="mb-4 text-sm leading-6 text-muted-foreground">还差：{state.readiness.missing.join("；")}</p>}
      {state.incidents.length > 0 && <p role="alert" className="mb-4 text-sm text-destructive">{state.incidents[0].title}。请在设置中查看详情。</p>}
      <Button className="h-12 w-full rounded-xl text-base" disabled={busy} onClick={state.account.loginStored && state.cards.length ? () => void collect() : () => void browser.tabs.create({ url: `${browser.runtime.getURL("/options.html")}#${state.account.loginStored ? "scan" : "connect"}` })}><RefreshCw className={busy ? "animate-spin" : ""} />{busy ? "正在更新用量…" : state.account.loginStored && state.cards.length ? "更新用量" : state.account.loginStored ? "读取卡片" : "连接 Google Fi"}</Button>
      <div className="mt-3 grid grid-cols-2 gap-3"><Button variant="outline" className="h-11 rounded-xl" onClick={() => void browser.tabs.create({ url: `${browser.runtime.getURL("/options.html")}#contacts` })}><Users />联系人</Button><Button variant="outline" className="h-11 rounded-xl" onClick={settings}>完整面板<ArrowUpRight /></Button></div>
      <footer className="mt-5 flex items-center justify-between text-xs text-muted-foreground"><span>更新于 {fmtAgo(state.lastSuccessAt, state.now)}</span><Button variant="ghost" size="sm" className="h-auto px-0 text-xs" onClick={settings}>设置<ChevronRight /></Button></footer>
    </>}
  </main>;
}
