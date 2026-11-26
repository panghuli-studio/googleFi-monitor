import { useEffect, useState } from "react";
import { browser } from "wxt/browser";
import { Plus, RefreshCw, Settings } from "lucide-react";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { CardName } from "@/components/card-name";
import { UsageBar } from "@/components/usage-bar";
import { api, fmtAgo, fmtDay, useAppState, type AppState } from "@/lib/api";
import { formatGb } from "@/lib/format-gb";
import { accountCards, accountName, bySeverity, cardsWithoutContact, levelOf, totalGb } from "@/lib/usage-view";
import { useTheme } from "./theme";

const openOptions = (hash = "") => void browser.tabs.create({ url: `${browser.runtime.getURL("/options.html")}${hash}` });

const openOverview = async () => {
  const page = browser.runtime.getURL("/options.html");
  const [existing] = await browser.tabs.query({ url: `${page}*` });
  if (!existing?.id) return openOptions("#overview");
  await browser.tabs.update(existing.id, { url: `${page}#overview`, active: true });
  await browser.windows.update(existing.windowId, { focused: true });
};

const SEV: Record<string, string> = { warn: "bg-(--warn-bg)", bad: "bg-(--bad-bg)" };

function Strip({ tone, children, action }: { tone: "warn" | "bad"; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role="alert" className={`flex items-center gap-2 rounded-[10px] px-3 py-2 text-[0.8125rem] ${tone === "bad" ? "bg-(--bad-bg)" : "bg-(--warn-bg)"}`}>
      <span aria-hidden className={tone === "bad" ? "text-(--bad)" : "text-(--warn)"}>▲</span>
      <span className="min-w-0 grow">{children}</span>
      {action}
    </div>
  );
}

function SetupView({ state }: { state: AppState }) {
  const hasLogin = state.accounts.some((a) => a.loginOk === true);
  const steps = [
    ["连接 Google Fi", hasLogin],
    ["监控的卡", state.cards.length > 0],
    ["连接我的 Telegram", state.telegram.configured && state.contacts.some((c) => c.isMain && c.connected)],
  ] as const;
  const left = steps.filter(([, done]) => !done).length;
  return (
    <>
      <section className="rounded-[14px] bg-card px-4 py-3">
        <h2 className="mb-2 font-semibold">{hasLogin ? `还差 ${left} 步，监控就开始了` : "连接 Google Fi，开始监控"}</h2>
        {hasLogin && (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {steps.map(([name, done], i) => (
              <li key={name} className="flex items-center gap-3">
                <span aria-hidden className={`inline-flex size-6 items-center justify-center rounded-full text-[0.8125rem] ${done ? "bg-(--ok-bg) text-(--ok)" : "bg-secondary text-muted-foreground"}`}>{done ? "✓" : i + 1}</span>
                <span className={done ? "text-muted-foreground" : ""}>{name}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <button type="button" className="min-h-12 w-full rounded-[14px] bg-primary text-base font-medium text-primary-foreground hover:brightness-110" onClick={() => openOptions("#settings")}>
        {hasLogin ? "继续设置" : "开始设置"}
      </button>
    </>
  );
}

export function Popup() {
  const { data: state, error, mutate } = useAppState();
  const [theme] = useTheme();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    // Local state is readable immediately; a slow Fi request must not hide cached cards.
    void (async () => {
      try {
        await api("/api/browser/detect", { method: "POST" });
        if (active) await mutate();
      } catch (err) {
        if (active) setCheckError(err instanceof Error ? err.message : "无法更新 Google Fi 用量");
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => { active = false; };
  }, [attempt, mutate]);
  const retry = () => {
    setChecking(true);
    setCheckError(null);
    setAttempt((value) => value + 1);
  };
  const collect = async () => {
    setBusy(true);
    try {
      const result = await api<{ ok: boolean; error?: string }>("/api/collect", { method: "POST" });
      if (result.ok) {
        setCheckError(null);
        setNote("用量已更新");
        setTimeout(() => setNote(""), 2500);
      } else toast.error(result.error ?? "采集失败");
      await mutate();
    } catch (err) { toast.error(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  const running = Boolean(state && state.accounts.some((a) => a.loginOk === true) && state.cards.length > 0);
  const worst = state ? bySeverity(state.cards).find((c) => levelOf(c) !== "ok") : undefined;
  const noContact = state ? cardsWithoutContact(state) : [];
  const incident = state?.incidents[0];
  const sub = !state ? "" : running ? note || `上次更新 ${fmtAgo(state.lastSuccessAt, state.now)}` : state.accounts.some((a) => a.loginOk === true) ? "设置还没有完成" : "还没有连接 Google Fi";
  return <main className="popup-shell flex flex-col gap-2">
    <Toaster theme={theme} />
    <header className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="brand-icon flex size-8 shrink-0 items-center justify-center rounded-[10px] text-base" aria-hidden>◉</span>
        <div className="min-w-0"><h1 className="text-[0.9375rem] leading-snug font-semibold">Google Fi Monitor</h1><p className="text-[0.8125rem] text-muted-foreground" role="status" aria-live="polite">{sub}{(checking || busy) && <>{sub && " · "}<span>正在更新…</span></>}</p></div>
      </div>
      {running && <button type="button" className="inline-flex size-9 items-center justify-center rounded-full border border-primary bg-primary text-primary-foreground disabled:opacity-50" aria-label="立即更新" title="立即更新" disabled={busy || checking} onClick={() => void collect()}><RefreshCw className={`size-[18px] ${busy || checking ? "motion-safe:animate-spin" : ""}`} /></button>}
    </header>
    {checkError && <Strip tone="warn" action={<button type="button" className="shrink-0 font-medium text-(--brand-text)" onClick={retry}>重试</button>}><span title={checkError}>刷新失败，{running ? "仍显示上次用量。" : "请重试或前往设置。"}</span><span className="sr-only">{checkError}</span></Strip>}
    {!state ? <div role="status">{error ? <><p className="text-sm text-destructive">{error.message}</p><button type="button" className="mt-3 rounded-[14px] border px-4 py-2" onClick={() => void mutate()}>重试</button></> : <><p className="mb-2 text-sm text-muted-foreground">正在读取本机数据…</p><Skeleton className="h-12 w-full" /></>}</div> : !running ? checking ? <p role="status" className="rounded-[14px] bg-card px-4 py-3 text-sm text-muted-foreground">正在检查已有的 Google Fi 登录状态…</p> : checkError ? null : <SetupView state={state} /> : <>
      {!state.readiness.ready && <div role="note" className="flex items-center gap-2 rounded-[10px] bg-(--warn-bg) px-3 py-2 text-[0.8125rem]"><span aria-hidden className="text-(--warn)">i</span><span className="grow">设置还没有完成：{state.readiness.missing[0]}</span><button type="button" className="rounded-lg px-2 py-1 text-(--brand-text) hover:bg-secondary" onClick={() => openOptions("#settings")}>继续设置</button></div>}
      {incident && <Strip tone="bad">{incident.title}{state.incidents.length > 1 ? `等 ${state.incidents.length} 项` : ""}</Strip>}
      {worst && !incident && <Strip tone={levelOf(worst) === "bad" ? "bad" : "warn"}><b>{worst.displayName} 已用 {Math.round(worst.percent ?? 0)}%</b> · {worst.contact ? `已通知 ${state.contacts.find((c) => c.key === worst.contact)?.name ?? ""}` : "这张卡没有联系人"}</Strip>}
      {noContact.length > 0 && <div role="note" className="flex items-center gap-2 rounded-[10px] bg-(--warn-bg) px-3 py-2 text-[0.8125rem]"><span aria-hidden className="text-(--warn)">i</span><span className="grow">{noContact.length} 张卡还没有联系人</span><button type="button" className="inline-flex rounded-lg p-1 text-(--brand-text) hover:bg-secondary" aria-label="去添加" title="去添加" onClick={() => openOptions("#contacts")}><Plus className="size-[18px]" /></button></div>}
      {state.accounts.map((account, ai) => {
        const cards = accountCards(state, account);
        return <section key={account.id} aria-label={accountName(state, account)} className="overflow-hidden rounded-[14px] bg-card pb-1">
          <div className="mb-1 flex items-center justify-between gap-3 bg-secondary px-4 py-2" style={{ borderLeft: `4px solid var(--acct-${(ai % 5) + 1})` }}>
            <span><b>{accountName(state, account)}</b> {account.cycle && <span className="text-[0.8125rem] text-muted-foreground">{fmtDay(account.cycle.start)} – {fmtDay(account.cycle.end - 1)}</span>}</span>
            <span className="tabular-nums"><b>{formatGb(totalGb(cards))}</b> <span className="text-[0.8125rem] text-muted-foreground">GB</span></span>
          </div>
          {bySeverity(cards).map((c) => {
            const level = levelOf(c);
            return <div key={c.id} className={`mx-2 grid min-h-9 grid-cols-[minmax(0,1fr)_64px_86px] items-center gap-3 rounded-[10px] px-2 ${SEV[level] ?? ""}`} title={`${c.displayName}：限额 ${c.limitGb} GB，${c.warningPercent}% 提醒${c.status === "unavailable" && c.statusReason ? `；${c.statusReason}` : ""}`}>
              <span className="truncate font-medium">{level !== "ok" && <span aria-hidden style={{ color: `var(--${level})` }}>▲ </span>}<CardName card={c} index={state.cards.indexOf(c)} /><span className="sr-only">{level !== "ok" ? `，${level === "bad" ? "已达限额" : "接近限额"} ${Math.round(c.percent ?? 0)}%` : c.status === "unavailable" ? "，无法更新" : ""}</span></span>
              <UsageBar className="h-1.5" percent={c.percent} warningPercent={c.warningPercent} label={`${c.displayName}（${c.warningPercent}% 时提醒）`} />
              <span className="whitespace-nowrap text-right text-[0.8125rem] tabular-nums" style={level !== "ok" ? { fontWeight: 600, color: `var(--${level})` } : undefined}>{c.usageGb === null ? "—" : formatGb(c.usageGb)} / {c.limitGb} GB</span>
            </div>;
          })}
        </section>;
      })}
    </>}
    <footer className="-mx-4 -mb-4 mt-2 flex items-center justify-between rounded-b-[20px] border-t bg-secondary px-4 py-2.5 text-[0.8125rem]">
      <button type="button" className="inline-flex rounded-lg p-1 hover:bg-card" aria-label="打开概览" title="打开概览" onClick={() => void openOverview()}><Settings className="size-[18px]" /></button>
      <span className="text-muted-foreground">V 0.1.0</span>
    </footer>
  </main>;
}
