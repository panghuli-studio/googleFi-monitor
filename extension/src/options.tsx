import { useCallback, useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster } from "@/components/ui/sonner";
import { Overview } from "@/components/overview";
import { ContactsTab } from "@/components/contacts-tab";
import { EventsTab } from "@/components/events-tab";
import { SettingsTab } from "@/components/settings-tab";
import { api, useAppState, type AppState } from "@/lib/api";
import type { CardFocus, GoTo } from "@/lib/usage-view";
import { BrowserLogin } from "./login-dialog";
import { useTheme, type Theme } from "./theme";

const sections = [
  { id: "overview", title: "概览", description: "" },
  { id: "contacts", title: "联系人", description: "" },
  { id: "events", title: "提醒记录", description: "" },
  { id: "settings", title: "基本设置", description: "" },
];

function sectionFromHash() {
  const id = location.hash.slice(1);
  if (id === "accounts") return "overview";
  if (id === "connect") return "settings";
  return sections.find((section) => section.id === id)?.id;
}

/** The dot on a nav item: set-up unfinished or the Google login expired (overview), Telegram unreachable (settings). */
const needsAttention = (id: string, state: AppState, telegramError?: string | null) =>
  id === "overview" ? state.accounts.some((a) => a.loginOk === false) || state.cards.some((c) => c.status === "unavailable") : id === "settings" ? state.telegram.enabled && (!state.telegram.configured || !state.contacts.some((c) => c.isMain && c.connected) || Boolean(telegramError)) : false;

export function Options() {
  const { data: state, error, mutate } = useAppState();
  const { data: browserStatus } = useSWR("/api/browser/status", (path) => api<{ telegramError: string | null }>(path), { refreshInterval: 5000 });
  const [theme, setTheme] = useTheme();
  const [tab, setTab] = useState(() => sectionFromHash() ?? "overview");
  const [focus, setFocus] = useState<CardFocus | null>(null);
  const goTo: GoTo = (id, opts) => {
    selectTab(id);
    if (opts?.cardId) setFocus({ cardId: opts.cardId, nonce: Date.now() });
  };
  const selectTab = (id: string) => {
    setTab(id);
    history.replaceState(null, "", `#${id}`);
  };
  useEffect(() => {
    const onHash = () => {
      const id = sectionFromHash();
      if (id) setTab(id);
    };
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  const [login, setLogin] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const refresh = useCallback(() => void mutate(), [mutate]);
  const collect = async () => {
    setCollecting(true);
    try {
      const result = await api<{ ok: boolean; error?: string; cards?: number }>("/api/collect", { method: "POST" });
      if (result.ok) toast.success(`采集完成，读到 ${result.cards} 张卡`);
      else toast.error(result.error ?? "采集失败");
    } catch (err) { toast.error(err instanceof Error ? err.message : String(err)); }
    finally { setCollecting(false); refresh(); }
  };
  useEffect(() => {
    if (location.hash === "#scan" && state?.account.loginStored) {
      history.replaceState(null, "", location.pathname);
      void collect();
    }
  }, [state?.account.loginStored]);
  const current = sections.find((item) => item.id === tab)!;
  return <>
    <Toaster theme={theme} />
    <header className="flex items-center justify-between gap-3 border-b px-8 py-4">
      <div className="flex items-center gap-3"><span aria-hidden className="brand-icon">◉</span><strong className="text-lg">Google Fi Monitor</strong><span className="text-[0.8125rem] text-muted-foreground">0.1.0</span></div>
    </header>
    <Tabs orientation="vertical" value={tab} onValueChange={(value) => selectTab(String(value))} className="options-layout">
      <aside className="options-aside">
        <TabsList aria-label="监控设置导航" className="options-nav">
          {sections.map(({ id, title }) => <TabsTrigger key={id} value={id}>{title}{state && needsAttention(id, state, browserStatus?.telegramError) && <span role="img" aria-label="需要处理" className="ml-auto size-2 rounded-full bg-(--bad)" />}</TabsTrigger>)}
        </TabsList>
      </aside>
      <main className="options-content">
        {(tab !== "overview" || !state) && <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <h1 className="text-[1.75rem] font-semibold tracking-[-0.01em]">{current.title}</h1>
        </div>}
        {!state ? <div role="status">{error ? <Alert variant="destructive"><AlertTitle>无法读取本机监控数据</AlertTitle><AlertDescription>{error.message}<Button variant="outline" onClick={refresh}>重试</Button></AlertDescription></Alert> : <><Skeleton className="mb-4 h-28 w-full" /><Skeleton className="h-64 w-full" /><span className="sr-only">正在加载</span></>}</div> : <>
          <TabsContent value="overview">
            <Overview title={current.title} state={state} refresh={refresh} goTo={goTo} focus={focus} collect={() => void collect()} collecting={collecting} addAccount={() => setLogin(true)} />
          </TabsContent>
          <TabsContent value="contacts"><ContactsTab state={state} refresh={refresh} goTo={goTo} /></TabsContent>
          <TabsContent value="events"><EventsTab state={state} /></TabsContent>
          <TabsContent value="settings">
            <SettingsTab state={state} refresh={refresh} telegramError={browserStatus?.telegramError} appearance={<Select value={theme} onValueChange={(value) => setTheme(value as Theme)}><SelectTrigger aria-label="颜色模式" className="min-h-10 w-[180px] rounded-[14px]"><SelectValue>{theme === "system" ? "跟随系统" : theme === "light" ? "浅色" : "深色"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="system">跟随系统</SelectItem><SelectItem value="light">浅色</SelectItem><SelectItem value="dark">深色</SelectItem></SelectContent></Select>} />
          </TabsContent>
        </>}
        <BrowserLogin open={login} onOpenChange={setLogin} onDone={refresh} />
      </main>
    </Tabs>
  </>;
}
