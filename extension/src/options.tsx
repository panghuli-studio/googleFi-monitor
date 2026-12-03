import { confirmedState, needsLogin, useFiCheck, type FiPhase } from "./fi-check";
import { useTranslation } from "@/lib/i18n";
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
import { HostedData } from "./hosted-data";
import { HostedOverview } from "@/components/extension-hosting";
import { Overview } from "@/components/overview";
import { ContactsTab } from "@/components/contacts-tab";
import { EventsTab } from "@/components/events-tab";
import { ScanDialog } from "@/components/scan-dialog";
import { PluginToolbar } from "./plugin-toolbar";
import { VersionLabel } from "./version-label";
import { isFaqHash } from "@/lib/faq-route";
import { api, useAppState, type AppState, type ScanResult } from "@/lib/api";
import type { CardFocus, GoTo } from "@/lib/usage-view";
import { BrowserLogin } from "./login-dialog";
import { AccountPicker } from "./account-picker";
import { useTheme } from "./theme";

const sections = [{ id: "overview" }, { id: "contacts" }, { id: "events" }, { id: "faq" }] as const;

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
  const { t } = useTranslation();
  if (phase === "checking") return <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />{t("fi.checking")}</p>;
  if (phase === "error") return <>
    <p className="text-sm" title={error ?? undefined}>{t("popup.unreadable")}</p>
    <span className="sr-only">{error}</span>
    <Button onClick={retry}>{t("common.retry")}</Button>
  </>;
  return phase === "signedOut" ? <Button onClick={signIn}>{t("overview.signIn")}</Button> : null;
}

export function Options() {
  // Subscribing here re-renders the whole page when the language changes.
  const { t } = useTranslation();
  useEffect(() => { document.title = `Usage Monitor for Google Fi™ · ${t("options.title")}`; }, [t]);

  const { data: state, error, mutate } = useAppState();
  const { data: browserStatus } = useSWR(
    "/api/browser/status",
    (path) => api<{ telegramError: string | null }>(path),
    { refreshInterval: 5000 },
  );
  const [theme, setTheme] = useTheme();
  const [tab, setTab] = useState<string>(() => sectionFromHash() ?? "overview");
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
  const [picker, setPicker] = useState(false);
  const collect = async () => {
    try {
      const result = await api<{ ok: boolean; error?: string; cards?: number }>(
        "/api/collect",
        { method: "POST" },
      );
      if (result.ok) toast.success(t("toast.collected", { count: result.cards ?? 0 }));
      else toast.error(result.error ?? t("popup.collectFailed"));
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
          <span className="text-[0.8125rem] text-muted-foreground"><VersionLabel environment={state?.environment} /></span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <LanguageControl saved={state?.locale} savedTimeZone={state?.timeZone} />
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
          <TabsList aria-label={t("nav.label")} className="options-nav">
            {sections.map(({ id }) => (
              <TabsTrigger key={id} value={id}>
                {t(`nav.${id}`)}
                {state &&
                  needsAttention(id, state, browserStatus?.telegramError) && (
                    <span
                      role="img"
                      aria-label={t("nav.attention")}
                      className="ml-auto size-2 rounded-full bg-(--bad)"
                    />
                  )}
              </TabsTrigger>
            ))}
          </TabsList>
        </aside>
        <main className="options-content">
          <h1 className="sr-only">{t(`nav.${current.id}`)}</h1>
          {!state ? (
            <div role="status">
              {error ? (
                <Alert variant="destructive">
                  <AlertTitle>{t("options.localUnreadable")}</AlertTitle>
                  <AlertDescription>
                    {error.message}
                    <Button variant="outline" onClick={refresh}>
                      {t("common.retry")}
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : (
                <>
                  <Skeleton className="mb-4 h-28 w-full" />
                  <Skeleton className="h-64 w-full" />
                  <span className="sr-only">{t("common.loading")}</span>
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
                        addAccount={() => setPicker(true)}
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
                {state.hosting?.enabled ? <HostedData tab="contacts" state={state} refresh={refresh} goTo={goTo} /> : <ContactsTab state={state} refresh={refresh} goTo={goTo} />}
              </TabsContent>
              <TabsContent value="events">
                {state.hosting?.enabled ? <HostedData tab="events" state={state} refresh={refresh} goTo={goTo} />
 : <EventsTab state={state} />}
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
          <AccountPicker open={picker} onOpenChange={setPicker} onDone={refresh} onNoneFound={() => setLogin(true)} />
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
