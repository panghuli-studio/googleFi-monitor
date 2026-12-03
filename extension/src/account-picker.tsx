import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { toast } from "sonner";
import { RefreshCw, Scan } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";

const MAX_ACCOUNTS = 5;

interface SignedIn { authuser: number; accountId: string; email: string | null; cards: string[]; added: boolean }

/** Lists the Fi accounts signed in to this browser; the user picks the ones to add. Signing in is offered only when there are none. */
export function AccountPicker({ open, onOpenChange, onDone, onNoneFound }: { open: boolean; onOpenChange: (open: boolean) => void; onDone: () => void; onNoneFound: () => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>{open && <PickerBody onDone={() => { onDone(); onOpenChange(false); }} onNoneFound={() => { onOpenChange(false); onNoneFound(); }} />}</Dialog>;
}

function PickerBody({ onDone, onNoneFound }: { onDone: () => void; onNoneFound: () => void }) {
  const { t } = useTranslation();
  const [accounts, setAccounts] = useState<SignedIn[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  // The parent re-renders on every poll; the lookup must not restart with it.
  const noneFound = useEffectEvent(onNoneFound);
  const load = useCallback(async () => {
    setError(null);
    setAccounts(null);
    try {
      const result = await api<{ accounts: SignedIn[] }>("/api/browser/signed-in", { method: "POST" });
      if (!result.accounts.length) noneFound();
      else setAccounts(result.accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const full = (accounts?.filter((a) => a.added).length ?? 0) + picked.size >= MAX_ACCOUNTS;
  const toggle = (id: string, on: boolean) => setPicked((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const scan = async () => {
    setAdding(true);
    try {
      const chosen = accounts!.filter((a) => picked.has(a.accountId)).map(({ authuser, accountId }) => ({ authuser, accountId }));
      const { added } = await api<{ added: number }>("/api/browser/signed-in/add", { method: "POST", body: { accounts: chosen } });
      toast.success(t("toast.accountsAdded", { count: added }));
      onDone();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      setAdding(false);
    }
  };
  const label = (a: SignedIn) => a.email ?? a.cards.join("、");
  const pill = "h-9 max-w-full rounded-full px-4 text-sm font-medium";

  return <DialogContent className="sm:max-w-[560px]">
    <DialogHeader>
      <DialogTitle className="sr-only">{t("accountPicker.title")}</DialogTitle>
      <DialogDescription>{accounts === null && !error ? t("accountPicker.checking") : t("accountPicker.found")}</DialogDescription>
    </DialogHeader>
    {error
      ? <p role="alert" className="text-sm text-(--bad)">{error}</p>
      : accounts === null
        ? <div role="status" aria-label={t("accountPicker.checking")} className="flex flex-wrap gap-2"><Skeleton className="h-9 w-42 rounded-full" /><Skeleton className="h-9 w-42 rounded-full" /></div>
        : <div role="group" aria-label={t("accountPicker.found")} className="flex flex-wrap gap-2">
          {accounts.map((a) => a.added
            ? <span key={a.accountId} className={`${pill} inline-flex items-center truncate bg-(--ok-bg) text-(--ok)`}><span className="sr-only">{t("accountPicker.added")}: </span>{label(a)}</span>
            : <PickToggle key={a.accountId} className={pill} pressed={picked.has(a.accountId)} disabled={adding || (full && !picked.has(a.accountId))} limit={full && !picked.has(a.accountId) ? t("accountPicker.limit", { max: MAX_ACCOUNTS }) : null} onPressedChange={(on) => toggle(a.accountId, on)}>{label(a)}</PickToggle>)}
        </div>}
    <DialogFooter>
      {error
        ? <Button onClick={() => void load()}><RefreshCw />{t("common.retry")}</Button>
        : <Button disabled={!picked.size || adding} onClick={() => void scan()}><Scan />{t("accountPicker.scan")}</Button>}
    </DialogFooter>
  </DialogContent>;
}

function PickToggle({ limit, className, children, ...props }: { limit: string | null; className: string; children: React.ReactNode; pressed: boolean; disabled: boolean; onPressedChange: (on: boolean) => void }) {
  const toggle = <Toggle variant="outline" className={`${className} block truncate aria-pressed:border-transparent aria-pressed:bg-(--warn-bg) aria-pressed:text-(--warn) data-pressed:border-transparent data-pressed:bg-(--warn-bg) data-pressed:text-(--warn)`} {...props}>{children}</Toggle>;
  if (!limit) return toggle;
  // A disabled control gets no pointer events, so the reason sits on a wrapper.
  return <Tooltip><TooltipTrigger render={<span className="max-w-full" tabIndex={0} />}>{toggle}</TooltipTrigger><TooltipContent>{limit}</TooltipContent></Tooltip>;
}
