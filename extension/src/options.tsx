import { CHECKING_TEXT, confirmedState, needsLogin, useFiCheck, type FiPhase } from "./fi-check";
import { useCallback, useEffect, useState } from "react";
import useSWR from "swr";
import { LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AppearanceMenu } from "@/components/appearance-menu";
import { LanguageControl } from "@/components/language-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster } from "@/components/ui/sonner";
import { FaqTab } from "@/components/faq-page";
import { HostedOverview } from "@/components/extension-hosting";
import { Overview } from "@/components/overview";
import { ContactsTab } from "@/components/contacts-tab";
import { EventsTab } from "@/components/events-tab";
import { ScanDialog } from "@/components/scan-dialog";
import { PluginToolbar } from "./plugin-toolbar";
import { APP_VERSION } from "@/lib/links";
import { isFaqHash } from "@/lib/faq-route";
import { api, useAppState, type AppState, type ScanResult } from "@/lib/api";
import type { CardFocus, GoTo } from "@/lib/usage-view";
import { BrowserLogin } from "./login-dialog";
import { useTheme } from "./theme";

const sections = [
  { id: "overview", title: "概览", description: "" },
  { id: "contacts", title: "联系人", description: "" },
  { id: "events", title: "提醒记录", description: "" },
  { id: "faq", title: "常见问题", description: "" },
];

function sectionFromHash() {
  if (isFaqHash(location.hash)) return "faq";
  const id = location.hash.slice(1);
  if (id === "accounts") return "overview";
  if (id === "connect" || id === "settings" || id === "login") return "overview";
  return sections.find((section) => section.id === id)?.id;
}

/** The dot on a nav item: set-up unfinished or the Google login expired (overview), Telegram unreachable (settings). */
const needsAttention = (
  id: string,
  state: AppState,
  telegramError?: string | null,
) =>
  state.hosting?.enabled
    ? (id === "overview" &&
        Boolean(state.hosting.snapshot?.accounts.some((a) => a.loginOk === false))) ||
      (id === "overview" && Boolean(state.hosting.error))
    : id === "overview"
    ? state.accounts.some((a) => a.loginOk === false) ||
      state.cards.some((c) => c.status === "unavailable")
    : id === "settings"
      ? state.telegram.enabled &&
        (!state.telegram.configured ||
          !state.contacts.some((c) => c.isMain && c.connected) ||
          Boolean(telegramError))
      : false;

function FiEmpty({ phase, error, retry, signIn }: { phase: FiPhase; error: string | null; retry: () => void; signIn: () => void }) {
  if (phase === "checking") return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />{CHECKING_TEXT}</p>;
  if (phase === "error") return <>
    <p className="text-sm" title={error ?? undefined}>没读到 Google Fi 用量</p>
    <span className="sr-only">{error}</span>
    <Button onClick={retry}>重试</Button>
  </>;
  return phase === "signedOut" ? <Button onClick={signIn}>登录 Google Fi</Button> : null;
}

export function Options() {
  const { data: state, error, mutate } = useAppState();
  const { data: browserStatus } = useSWR(
    "/api/browser/status",
    (path) => api<{ telegramError: string | null }>(path),
    { refreshInterval: 5000 },
  );
  const [theme, setTheme] = useTheme();
  const [tab, setTab] = useState(() => sectionFromHash() ?? "overview");
  const [notificationRequest, setNotificationRequest] = useState(() =>
    ["#connect", "#settings"].includes(location.hash) ? 1 : 0,
  );
  const [focus, setFocus] = useState<CardFocus | null>(null);
  const recheck = useCallback(() => mutate(), [mutate]);
  const fi = useFiCheck(recheck);
  const { retry: checkFi } = fi;
  // The popup's sign-in button lands here; the dialog opens only if the check confirms it is needed.
  const [wantsLogin, setWantsLogin] = useState(() => location.hash === "#login");
  const goTo: GoTo = (id, opts) => {
    if (id === "settings") setNotificationRequest((value) => value + 1);
    selectTab(id);
    if (opts?.cardId) setFocus({ cardId: opts.cardId, nonce: Date.now() });
  };
  const selectTab = (id: string) => {
    const section = id === "settings" || id === "connect" ? "overview" : id;
    setTab(section);
    history.replaceState(null, "", section === "faq" ? "#/faq" : `#${section}`);
  };
  useEffect(() => {
    const onHash = () => {
      const id = sectionFromHash();
      if (location.hash === "#login") {
        setWantsLogin(true);
        checkFi();
      }
      if (["#connect", "#settings"].includes(location.hash))
        setNotificationRequest((value) => value + 1);
      if (id) setTab(id);
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, [checkFi]);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const scanAccount = async (accountId: string) => {
    try {
      setScan(
        await api<ScanResult>("/api/scan", {
          method: "POST",
          body: { accountId },
        }),
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };
  const [login, setLogin] = useState(false);
  const refresh = useCallback(() => void mutate(), [mutate]);
  const collect = async () => {
    try {
      const result = await api<{ ok: boolean; error?: string; cards?: number }>(
        "/api/collect",
        { method: "POST" },
      );
      if (result.ok) toast.success(`采集完成，读到 ${result.cards} 张卡`);
      else toast.error(result.error ?? "采集失败");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      refresh();
    }
  };
  useEffect(() => {
    if (location.hash === "#scan" && state?.account.loginStored) {
      history.replaceState(null, "", location.pathname);
      void collect();
    }
  }, [state?.account.loginStored]);
  const current = sections.find((item) => item.id === tab)!;
  return (
    <>
      <Toaster theme={theme} />
      <header className="flex items-center justify-between gap-3 border-b px-4 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <span aria-hidden className="brand-icon">
            ◉
          </span>
          <strong className="text-lg">Usage Monitor for Google Fi™</strong>
          <span className="text-[0.8125rem] text-muted-foreground">{APP_VERSION}{state?.environment ? ` · ${state.environment.label}` : ""}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <LanguageControl saved={state?.locale} />
          <AppearanceMenu mode={theme} onChange={setTheme} />
        </div>
      </header>
      <Tabs
        orientation="vertical"
        value={tab}
        onValueChange={(value) => selectTab(String(value))}
        className="options-layout"
      >
        <aside className="options-aside">
          <TabsList aria-label="监控设置导航" className="options-nav">
            {sections.map(({ id, title }) => (
              <TabsTrigger key={id} value={id}>
                {title}
                {state &&
                  needsAttention(id, state, browserStatus?.telegramError) && (
                    <span
                      role="img"
                      aria-label="需要处理"
                      className="ml-auto size-2 rounded-full bg-(--bad)"
                    />
                  )}
              </TabsTrigger>
            ))}
          </TabsList>
        </aside>
        <main className="options-content">
          <h1 className="sr-only">{current.title}</h1>
          {!state ? (
            <div role="status">
              {error ? (
                <Alert variant="destructive">
                  <AlertTitle>无法读取本机监控数据</AlertTitle>
                  <AlertDescription>
                    {error.message}
                    <Button variant="outline" onClick={refresh}>
                      重试
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : (
                <>
                  <Skeleton className="mb-4 h-28 w-full" />
                  <Skeleton className="h-64 w-full" />
                  <span className="sr-only">正在加载</span>
                </>
              )}
            </div>
          ) : (
            <>
              <TabsContent value="overview">
                {state.hosting?.enabled ? (
                  <div className="flex flex-col gap-6">
                    <PluginToolbar
                      notificationRequest={notificationRequest}
                      state={state}
                      refresh={refresh}
                      telegramError={browserStatus?.telegramError}
                      addAccount={() => setLogin(true)}
                    />
                    <HostedOverview state={state} refresh={refresh} />
                  </div>
                ) : (
                  <Overview
                    toolbar={
                      <PluginToolbar
                        notificationRequest={notificationRequest}
                        state={state}
                        refresh={refresh}
                        telegramError={browserStatus?.telegramError}
                        addAccount={() => setLogin(true)}
                      />
                    }
                    scanAccount={(id) => void scanAccount(id)}
                    state={confirmedState(state, fi.phase)}
                    signIn={() => setLogin(true)}
                    empty={<FiEmpty phase={fi.phase} error={fi.error} retry={fi.retry} signIn={() => setLogin(true)} />}
                    refresh={refresh}
                    goTo={goTo}
                    focus={focus}
                    collect={() => void collect()}
                    addAccount={() => setLogin(true)}
                  />
                )}
              </TabsContent>
              <TabsContent value="contacts">
                {state.hosting?.enabled ? <p>托管中的联系人请在网页版后台管理。</p> : <ContactsTab state={state} refresh={refresh} goTo={goTo} />}
              </TabsContent>
              <TabsContent value="events">
                {state.hosting?.enabled ? <p>托管中的提醒记录请在网页版后台查看。</p> : <EventsTab state={state} />}
              </TabsContent>

              <TabsContent value="faq">
                <FaqTab />
              </TabsContent>
            </>
          )}
          {state && (
            <ScanDialog
              state={state}
              result={scan}
              onClose={() => setScan(null)}
              onApplied={refresh}
            />
          )}
          <BrowserLogin
            open={login || Boolean(wantsLogin && state && !state.hosting?.enabled && needsLogin(state, fi.phase))}
            onOpenChange={(open) => {
              setLogin(open);
              if (!open) setWantsLogin(false);
            }}
            onDone={() => {
              setWantsLogin(false);
              fi.retry();
            }}
          />
        </main>
      </Tabs>
    </>
  );
}
