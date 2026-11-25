import { useCallback, useEffect, useState } from "react";
import useSWR from "swr";
import { Activity, ChartNoAxesCombined, UserRound, ChevronRight, CircleHelp, Radio, RefreshCw, Settings2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Toaster } from "@/components/ui/sonner";
import { Overview } from "@/components/overview";
import { AccountsTab } from "@/components/accounts-tab";
import { ContactsTab } from "@/components/contacts-tab";
import { EventsTab } from "@/components/events-tab";
import { SettingsTab } from "@/components/settings-tab";
import { SetupWizard } from "@/components/setup-wizard";
import { ScanDialog } from "@/components/scan-dialog";
import { api, fmtAgo, useAppState, type ScanResult } from "@/lib/api";
import { BrowserLogin } from "./login-dialog";
import { useTheme, type Theme } from "./theme";

const sections = [
  { id: "overview", title: "用量概览", description: "每张卡的用量、阈值和每日变化。", icon: ChartNoAxesCombined },
  { id: "accounts", title: "账号", description: "每个 Google Fi 账号的扫描、联系人识别和已忽略的卡。", icon: UserRound },
  { id: "contacts", title: "联系人", description: "管理主卡与副卡联系人，分配提醒接收人。", icon: Users },
  { id: "events", title: "事件记录", description: "查看用量提醒、异常和通知发送情况。", icon: Activity },
  { id: "settings", title: "基本设置", description: "管理 Google 账号、Telegram 与采集偏好。", icon: Settings2 },
];

export function Options() {
  const { data: state, error, mutate } = useAppState();
  const { data: browserStatus } = useSWR("/api/browser/status", (path) => api<{ telegramError: string | null }>(path), { refreshInterval: 5000 });
  const [theme, setTheme] = useTheme();
  const [tab, setTab] = useState(() => sections.find((section) => `#${section.id}` === location.hash)?.id ?? "overview");
  const [wizard, setWizard] = useState(false);
  const [login, setLogin] = useState(() => location.hash === "#connect");
  const [scanning, setScanning] = useState(false);
  const [collecting, setCollecting] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const refresh = useCallback(() => void mutate(), [mutate]);
  const scan = useCallback(async () => {
    setScanning(true);
    try { setScanResult(await api<ScanResult>("/api/scan", { method: "POST" })); }
    catch (err) { toast.error(err instanceof Error ? err.message : String(err)); }
    finally { setScanning(false); refresh(); }
  }, [refresh]);
  useEffect(() => {
    if (location.hash === "#scan" && state?.account.loginStored) {
      history.replaceState(null, "", location.pathname);
      void scan();
    }
  }, [scan, state?.account.loginStored]);
  const collect = async () => {
    setCollecting(true);
    try {
      const result = await api<{ ok: boolean; error?: string; cards?: number }>("/api/collect", { method: "POST" });
      if (result.ok) toast.success(`采集完成，读到 ${result.cards} 张卡`);
      else toast.error(result.error ?? "采集失败");
    } catch (err) { toast.error(err instanceof Error ? err.message : String(err)); }
    finally { setCollecting(false); refresh(); }
  };
  const current = sections.find((item) => item.id === tab)!;
  return <>
    <Toaster theme={theme} />
    <header className="flex items-center justify-between gap-4 border-b px-6 py-5 sm:px-10">
      <div className="flex items-center gap-3"><span className="brand-icon flex size-10 items-center justify-center rounded-xl"><Radio className="size-6" /></span><div><span className="text-lg font-semibold">Google Fi Monitor</span><span className="ml-3 text-xs text-muted-foreground">0.1.0</span></div></div>
      <span className="hidden text-sm text-muted-foreground sm:block">你的用量与提醒，都在这里</span>
    </header>
    <Tabs orientation="vertical" value={tab} onValueChange={(value) => setTab(String(value))} className="options-layout">
      <aside className="min-w-0">
        <TabsList aria-label="监控设置导航" className="options-nav">
          {sections.map(({ id, title, icon: Icon }) => <TabsTrigger key={id} value={id}><Icon className="mr-2 size-4" />{title}</TabsTrigger>)}
        </TabsList>
        <div className="mt-8 hidden border-t px-4 pt-6 text-xs leading-6 text-muted-foreground md:block"><CircleHelp className="mb-2 size-4" />Chrome 运行时自动采集。<br />Google Fi 页面可以关闭。</div>
      </aside>
      <main className="options-content">
        <div className="mb-8 flex flex-wrap items-start justify-between gap-4">
          <div><h1 className="text-[1.75rem] font-semibold tracking-tight">{current.title}</h1><p className="mt-2 text-sm text-muted-foreground">{current.description}</p></div>
          <Button variant="ghost" onClick={() => setWizard(true)} disabled={!state}>配置向导<ChevronRight /></Button>
        </div>
        {!state ? <div role="status">{error ? <Alert variant="destructive"><AlertTitle>无法读取本机监控数据</AlertTitle><AlertDescription>{error.message}<Button variant="outline" onClick={refresh}>重试</Button></AlertDescription></Alert> : <><Skeleton className="mb-4 h-28 w-full" /><Skeleton className="h-64 w-full" /><span className="sr-only">正在加载</span></>}</div> : <>
          {!state.readiness.ready && <Alert className="mb-6"><AlertTitle>完成配置后开始监控</AlertTitle><AlertDescription>{state.readiness.missing.join("；")}<Button variant="link" className="brand-text h-auto p-0" onClick={() => setWizard(true)}>继续配置<ChevronRight /></Button></AlertDescription></Alert>}
          {state.incidents.map((incident) => <Alert key={incident.key} variant="destructive" className="mb-4"><AlertTitle>{incident.title}</AlertTitle><AlertDescription>{incident.detail}</AlertDescription></Alert>)}
          {browserStatus?.telegramError && <Alert variant="destructive" className="mb-4"><AlertTitle>Telegram 暂时无法连接</AlertTitle><AlertDescription>{browserStatus.telegramError}</AlertDescription></Alert>}
          <TabsContent value="overview">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-muted-foreground">最近采集 {fmtAgo(state.lastSuccessAt, state.now)}</p><div className="flex gap-2"><Button variant="outline" disabled={scanning || !state.account.loginStored} onClick={() => void scan()}><RefreshCw className={scanning ? "animate-spin" : ""} />{scanning ? "扫描中…" : "扫描卡片"}</Button><Button disabled={collecting || !state.account.loginStored} onClick={() => void collect()}>{collecting ? "采集中…" : "立即采集"}</Button></div></div>
            <Overview state={state} refresh={refresh} contactName={(key) => state.contacts.find((contact) => contact.key === key)?.name ?? "未选择"} />
          </TabsContent>
          <TabsContent value="accounts"><AccountsTab state={state} refresh={refresh} addAccount={() => setLogin(true)} /></TabsContent>
          <TabsContent value="contacts"><ContactsTab state={state} refresh={refresh} /></TabsContent>
          <TabsContent value="events"><EventsTab state={state} /></TabsContent>
          <TabsContent value="settings">
            <Card className="mb-6"><CardHeader><CardTitle>外观</CardTitle><CardDescription>为弹窗与设置页选择舒适的显示方式。</CardDescription></CardHeader><CardContent className="flex items-center justify-between gap-4"><div><p className="font-medium">颜色模式</p><p className="text-sm text-muted-foreground">跟随系统会随设备设置自动切换。</p></div><Select value={theme} onValueChange={(value) => setTheme(value as Theme)}><SelectTrigger aria-label="颜色模式" className="w-40"><SelectValue>{theme === "system" ? "跟随系统" : theme === "light" ? "浅色" : "深色"}</SelectValue></SelectTrigger><SelectContent><SelectItem value="system">跟随系统</SelectItem><SelectItem value="light">浅色</SelectItem><SelectItem value="dark">深色</SelectItem></SelectContent></Select></CardContent></Card>
            <SettingsTab state={state} refresh={refresh} openLogin={() => setLogin(true)} />
          </TabsContent>
          <SetupWizard open={wizard} onOpenChange={setWizard} state={state} refresh={refresh} openLogin={() => setLogin(true)} scan={() => void scan()} />
          <ScanDialog state={state} result={scanResult} onClose={() => setScanResult(null)} onApplied={refresh} />
        </>}
        <BrowserLogin open={login} onOpenChange={setLogin} onDone={() => { refresh(); void scan(); }} />
      </main>
    </Tabs>
  </>;
}
