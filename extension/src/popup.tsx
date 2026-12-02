import { FEEDBACK_URL } from "@/lib/links";
import { useCallback, useState } from "react";
import { browser } from "wxt/browser";
import { BellOff, Info, LoaderCircle, Plus, RefreshCw, Send, Settings, ShieldAlert, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { HostedHeaderActions, HostedOverview } from "@/components/extension-hosting";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { FaqLinkContext, IconButton, IconTip } from "@/components/icon-tip";
import { CardName } from "@/components/card-name";
import { UsageBar } from "@/components/usage-bar";
import { api, fmtAgo, useAppState } from "@/lib/api";
import { formatGb } from "@/lib/format-gb";
import { accountCards, accountName, bySeverity, cardsWithoutContact, cycleRange, levelOf, listedCards, totalGb } from "@/lib/usage-view";
import { confirmedState, isRechecking, needsLogin, useFiCheck, type FiPhase } from "./fi-check";
import { useTranslation } from "@/lib/i18n";
import { useTheme } from "./theme";
import { VersionLabel } from "./version-label";

const openOptions = (hash = "") => void browser.tabs.create({ url: `${browser.runtime.getURL("/options.html")}${hash}` });

const openOverview = async (hash = "#overview") => {
  const page = browser.runtime.getURL("/options.html");
  const [existing] = await browser.tabs.query({ url: `${page}*` });
  if (!existing?.id) return openOptions(hash);
  await browser.tabs.update(existing.id, { url: `${page}${hash}`, active: true });
  await browser.windows.update(existing.windowId, { focused: true });
};

const SEV: Record<string, string> = { warn: "bg-(--warn-bg)", bad: "bg-(--bad-bg)" };

function Strip({ tone, children, action }: { tone: "warn" | "bad"; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role="alert" className={`flex items-center gap-2 rounded-[10px] px-3 py-2 text-[0.8125rem] ${tone === "bad" ? "bg-(--bad-bg)" : "bg-(--warn-bg)"}`}>
      <TriangleAlert aria-hidden className={`size-4 shrink-0 ${tone === "bad" ? "text-(--bad)" : "text-(--warn)"}`} />
      <span className="min-w-0 grow">{children}</span>
      {action}
    </div>
  );
}

function EmptyView({ phase, error, retry }: { phase: FiPhase; error: string | null; retry: () => void }) {
  const { t } = useTranslation();
  if (phase === "checking") return <section role="status" className="rounded-[14px] bg-card px-4 py-3">
    <p className="flex items-center gap-2 text-sm"><LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />{t("fi.checking")}</p>
    <Skeleton className="mt-2 h-3.5 w-[70%]" />
  </section>;
  const [title, label, icon, action] = phase === "signedOut"
    ? [t("popup.signedOut"), t("overview.signIn"), <ShieldAlert key="i" />, () => void openOverview("#login")] as const
    : phase === "error"
      ? [t("popup.unreadable"), t("common.retry"), <RefreshCw key="i" />, retry] as const
      : [t("popup.noCards"), t("popup.openOverview"), <Settings key="i" />, () => void openOverview()] as const;
  return <>
    <section className="rounded-[14px] bg-card px-4 py-3">
      <h2 className="mb-2 font-semibold" title={error ?? undefined}>{title}</h2>
      {error && <span className="sr-only">{error}</span>}
    </section>
    <Button type="button" size="lg" className="h-12 w-full text-base" onClick={action}>{icon}{label}</Button>
  </>;
}

export function Popup() {
  // Subscribing here re-renders the whole popup when the language changes.
  const { t } = useTranslation();
  const { data: state, error, mutate } = useAppState();
  const [theme] = useTheme();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const refresh = useCallback(() => mutate(), [mutate]);
  const fi = useFiCheck(refresh);
  const checking = fi.phase === "checking";
  const collect = async () => {
    setBusy(true);
    try {
      const result = await api<{ ok: boolean; error?: string }>("/api/collect", { method: "POST" });
      if (result.ok) {
        setNote(t("popup.updated"));
        setTimeout(() => setNote(""), 2500);
      } else toast.error(result.error ?? t("popup.collectFailed"));
      await mutate();
    } catch (err) { toast.error(err instanceof Error ? err.message : String(err)); }
    finally { setBusy(false); }
  };
  const running = Boolean(state?.cards.length);
  const shown = state ? confirmedState(state, fi.phase) : undefined;
  const worst = state ? bySeverity(state.cards).find((c) => levelOf(c) !== "ok") : undefined;
  const noContact = state ? cardsWithoutContact(state) : [];
  const incident = shown?.incidents[0];
  const rechecking = state ? isRechecking(state, fi.phase) : false;
  const relogin = state ? needsLogin(state, fi.phase) : false;
  const fix = relogin || incident?.type === "account_mismatch"
    ? <Button type="button" size="sm" className="shrink-0" onClick={() => void openOverview("#login")}><ShieldAlert />{t("popup.relogin")}</Button>
    : !incident || incident.type === "login" ? null
    : incident.type === "notify_failed" || state?.telegram.error
      ? <Button type="button" size="sm" className="shrink-0" onClick={() => openOptions("#settings")}><Send />{t("popup.checkTelegram")}</Button>
      : <Button type="button" size="sm" className="shrink-0" disabled={busy || checking} onClick={() => void collect()}><RefreshCw />{t("common.retry")}</Button>;
  const hosted = state?.hosting?.enabled;
  const sub = !state ? "" : !running ? fi.phase === "signedOut" ? t("popup.notConnected") : "" : rechecking ? t("fi.checking") : note || t("popup.lastUpdated", { ago: fmtAgo(state.lastSuccessAt, state.now) });
  const updating = !hosted && running && !rechecking && (checking || busy);
  return <FaqLinkContext.Provider value={(faq) => openOptions(`#/faq/${faq}`)}><Toaster theme={theme} /><main className="popup-shell flex flex-col gap-2">
    <header className="flex items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <span className="brand-icon flex size-8 shrink-0 items-center justify-center rounded-[10px] text-base" aria-hidden>◉</span>
        <div className="min-w-0"><h1 className="text-[0.9375rem] leading-snug font-semibold">Usage Monitor for Google Fi™</h1>{hosted && state ? <div className="flex items-center gap-2"><p className="text-[0.8125rem] text-muted-foreground" role="status">{t("hosted.title")}</p><HostedHeaderActions state={state} refresh={refresh} /></div> : <p className="text-[0.8125rem] text-muted-foreground" role="status" aria-live="polite">{sub}{updating && <> · <span>{t("popup.updating")}</span></>}</p>}</div>
      </div>
      {!hosted && running && (fix && !rechecking ? fix : <IconButton tip="update" variant="default" disabled={busy || checking} icon={<RefreshCw className={busy || checking ? "motion-safe:animate-spin" : ""} />} onClick={() => void collect()} />)}
    </header>
    {!hosted && running && fi.error && <Strip tone="warn" action={<Button type="button" variant="ghost" size="sm" className="shrink-0 text-(--brand-text)" onClick={fi.retry}>{t("common.retry")}</Button>}><span title={fi.error}>{t("popup.refreshFailed")}</span><span className="sr-only">{fi.error}</span></Strip>}
    {hosted && state ? <HostedOverview state={state} refresh={() => void mutate()} compact /> : !state ? <div role="status">{error ? <><p className="text-sm text-destructive">{error.message}</p><Button type="button" variant="outline" className="mt-3" onClick={() => void mutate()}>{t("common.retry")}</Button></> : <><p className="mb-2 text-sm text-muted-foreground">{t("popup.reading")}</p><Skeleton className="h-12 w-full" /></>}</div> : !running ? <EmptyView phase={fi.phase} error={fi.error} retry={fi.retry} /> : <>
      {!state.readiness.ready && !relogin && !checking && <div role="note" className="flex items-center gap-2 rounded-[10px] bg-(--warn-bg) px-3 py-2 text-[0.8125rem]"><Info aria-hidden className="size-4 shrink-0 text-(--warn)" /><span className="grow">{t("popup.setupIncomplete", { missing: state.readiness.missing[0] })}</span><Button type="button" variant="ghost" size="sm" className="text-(--brand-text)" onClick={() => void openOverview()}>{t("popup.continueSetup")}</Button></div>}
      {incident && <Strip tone="bad">{incident.title}{shown && shown.incidents.length > 1 ? t("popup.moreIncidents", { count: shown.incidents.length }) : ""}</Strip>}
      {((worst && !incident) || noContact.length > 0) && (
        <div className={`flex items-center gap-2 rounded-[10px] px-3 py-2 text-[0.8125rem] ${worst && !incident && levelOf(worst) === "bad" ? "bg-(--bad-bg)" : "bg-(--warn-bg)"}`}>
          {worst && !incident && (
            <span role="alert" className="inline-flex min-w-0 items-center gap-1 font-medium" title={`${t("popup.worst", { name: worst.displayName, percent: Math.round(worst.percent ?? 0) })} · ${worst.contact ? t("popup.notified", { name: state.contacts.find((c) => c.key === worst.contact)?.name ?? "" }) : t("popup.cardNoContact")}`}>
              <TriangleAlert aria-hidden className={`size-4 shrink-0 ${levelOf(worst) === "bad" ? "text-(--bad)" : "text-(--warn)"}`} />
              <span className="truncate">{worst.displayName.replace(/ tg-.*/, "")} {Math.round(worst.percent ?? 0)}%</span>
            </span>
          )}
          {worst && !incident && noContact.length > 0 && <span aria-hidden>·</span>}
          {noContact.length > 0 && (
            <IconTip id="no_contact" label={null} render={<Button type="button" variant="ghost" size="sm" className="h-auto min-w-0 gap-1 px-1 py-0.5 text-[0.8125rem] font-normal" onClick={() => openOptions("#contacts")} />}>
              <Info aria-hidden className="size-4 text-(--warn)" />
              <span>{t("overview.noContact", { count: noContact.length })}</span>
              <Plus aria-hidden className="size-4 text-(--brand-text)" />
            </IconTip>
          )}
        </div>
      )}
      {state.accounts.map((account, ai) => {
        return <section key={account.id} aria-label={accountName(state, account)} className="overflow-hidden rounded-[14px] bg-card pb-1">
          <div className="mb-1 flex items-center justify-between gap-3 bg-secondary px-4 py-2" style={{ borderLeft: `4px solid var(--acct-${(ai % 5) + 1})` }}>
            <span><b>{accountName(state, account)}</b> {account.cycle && <span className="text-[0.8125rem] text-muted-foreground">{cycleRange(account)}</span>}</span>
            <span className="tabular-nums"><b>{formatGb(totalGb(accountCards(state, account)))}</b> <span className="text-[0.8125rem] text-muted-foreground">GB</span></span>
          </div>
          {bySeverity(listedCards(state, account)).map((c) => {
            const level = levelOf(c);
            return <div key={c.id} className={`mx-2 grid min-h-9 grid-cols-[minmax(0,1fr)_48px_74px] items-center gap-2 rounded-[10px] px-2 ${SEV[level] ?? ""}`} title={`${t("popup.cardTitle", { name: c.displayName, limit: c.limitGb, percent: c.warningPercent })}${c.status === "unavailable" && c.statusReason ? `${t("common.listSeparator")}${c.statusReason}` : ""}`}>
              <span className="flex min-w-0 items-center gap-1 font-medium">{level !== "ok" && <IconTip id={level === "bad" ? "sev_bad" : "sev_warn"} label={`${t(level === "bad" ? "popup.levelBad" : "popup.levelWarn")} ${Math.round(c.percent ?? 0)}%`} className="shrink-0"><TriangleAlert className="size-3.5" style={{ color: `var(--${level})` }} /></IconTip>}<CardName card={c} index={state.cards.indexOf(c)} keySlot={false} />{!c.alertsEnabled && <IconTip id="alert_off_ro" label={t("popup.alertsOff")} className="shrink-0 text-muted-foreground"><BellOff className="size-3.5" /></IconTip>}{level === "ok" && c.status === "unavailable" && <span className="sr-only">{t("common.comma")}{t("popup.unavailable")}</span>
}</span>
              <UsageBar className="h-1.5" percent={c.percent} warningPercent={c.warningPercent} label={t("card.barLabel", { name: c.displayName, percent: c.warningPercent })} />
              <span className="whitespace-nowrap text-right text-[0.8125rem] tabular-nums" style={level !== "ok" ? { fontWeight: 600, color: `var(--${level})` } : undefined}>{c.usageGb === null ? "—" : formatGb(c.usageGb)} / {c.limitGb} GB</span>
            </div>;
          })}
        </section>;
      })}
    </>}
    <footer className="-mx-4 -mb-3.5 mt-2 grid grid-cols-[1fr_auto_1fr] items-center rounded-b-[20px] border-t bg-secondary px-4 py-2.5 text-[0.8125rem]">
      <IconButton tip="open_overview" label={t("popup.openOverview")} size="icon-sm" className="justify-self-start" icon={<Settings />} onClick={() => void openOverview()} />
      <span className="text-muted-foreground"><VersionLabel environment={state?.environment} prefix="V " /></span>
      <a className="justify-self-end inline-flex min-h-7 items-center hover:underline" href={FEEDBACK_URL} target="_blank" rel="noreferrer">{t("popup.feedback")}</a>

    </footer>
  </main></FaqLinkContext.Provider>;
}
