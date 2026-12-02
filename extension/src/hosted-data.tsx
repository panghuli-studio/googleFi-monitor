import useSWR from "swr";
import { RefreshCw, Server } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { ContactsTab } from "@/components/contacts-tab";
import { EventsTab } from "@/components/events-tab";
import { IconButton, IconTip } from "@/components/icon-tip";
import { hostedAppState } from "@/components/extension-hosting";
import { api, fmtTime, type AppState } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import type { GoTo } from "@/lib/usage-view";
import type { HostedCache, HostedContactsData, HostedEvent } from "../../server/src/hosting-protocol.ts";

function contactsState(local: AppState, data: HostedContactsData): AppState {
  const projected = hostedAppState({ ...local, hosting: { ...local.hosting!, snapshot: data.snapshot } });
  return {
    ...projected,
    configVersion: data.configVersion,
    contacts: data.contacts,
    adminContacts: data.contacts.filter((c) => c.isMain).map((c) => c.key),
    telegram: { ...data.telegram, last4: null },
    cards: projected.cards.map((card) => ({ ...card, contact: data.contacts.find((c) => c.cardIds.includes(card.id))?.key ?? null })),
  };
}

export function HostedData({ tab, state, refresh: refreshState, goTo }: { tab: "contacts" | "events"; state: AppState; refresh: () => void; goTo: GoTo }) {
  const { t } = useTranslation();
  const connection = JSON.stringify([state.hosting?.backendUrl, state.hosting?.paired, state.hosting?.clientId]);
  const contacts = useSWR<HostedCache<HostedContactsData>>(
    tab === "contacts" ? ["/api/browser/hosting/contacts", connection] : null,
    ([path]: [string, string]) => api(path),
    { refreshInterval: (value) => value?.data?.contacts.some((c) => c.invitePending) ? 3000 : 30_000, shouldRetryOnError: false },
  );
  const events = useSWR<HostedCache<HostedEvent[]>>(
    tab === "events" ? ["/api/browser/hosting/events", connection] : null,
    ([path]: [string, string]) => api(path),
    { refreshInterval: 30_000, shouldRetryOnError: false },
  );
  const cache = tab === "contacts" ? contacts.data : events.data;
  const error = tab === "contacts" ? contacts.error : events.error;
  const busy = tab === "contacts" ? contacts.isValidating : events.isValidating;
  const refresh = () => { if (tab === "contacts") void contacts.mutate(); else void events.mutate(); refreshState(); };
  const failed = Boolean(cache?.error || error);
  const message = cache?.status === 401 ? t("hostedData.gone") : failed ? cache?.data ? t("hostedData.offline") : t("hostedData.error") : null;
  const host = state.hosting?.backendUrl ? new URL(state.hosting.backendUrl).host : "";
  return <div className="flex flex-col gap-4" data-testid="hosted-data">
    {message && <Alert variant="destructive"><AlertDescription>{message}</AlertDescription></Alert>}
    <div className="flex items-center justify-between gap-3">
      <IconTip id="hosted_data_source" v={`${host} · ${fmtTime(cache?.syncedAt)}`} label={t("hostedData.source", { host, time: fmtTime(cache?.syncedAt) })} render={<span role="img" tabIndex={0} className="inline-flex min-w-0 items-center gap-2 text-[0.8125rem] text-muted-foreground" />}><Server aria-hidden className="size-4 shrink-0" /><span className="truncate">{host}</span></IconTip>
      <IconButton tip="hosted_data_refresh" label={t("hostedData.refresh")} icon={<RefreshCw aria-hidden className="size-4" />} disabled={busy || cache?.status === 401} onClick={refresh} />
    </div>
    {!cache?.data ? failed ? null : <section aria-busy="true" className="rounded-[20px] bg-card p-6"><div role="progressbar" aria-label={t("common.loading")}><Skeleton className="mb-3 h-11" /><Skeleton className="mb-3 h-11" /><Skeleton className="h-11" /></div></section> : tab === "contacts" && contacts.data?.data ? (
      <ContactsTab state={contactsState(state, contacts.data.data)} refresh={refresh} goTo={goTo} readOnly={failed} hosted />
    ) : events.data?.data ? <EventsTab state={state} events={events.data.data} /> : null}
  </div>;
}
