import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { ArrowUpRight, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";

export function BrowserLogin({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (open: boolean) => void; onDone: () => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}>{open && <LoginBody onDone={() => { onDone(); onOpenChange(false); }} />}</Dialog>;
}
function LoginBody({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const { data, mutate } = useSWR("/api/browser/status", (path) => api<{ pending: boolean; loginOk: boolean; loginError: string | null }>(path), { refreshInterval: 1000 });
  const [stage, setStage] = useState<"initial" | "opening" | "waiting">("initial");
  useEffect(() => {
    if (stage === "waiting" && data?.loginOk && !data.pending && !data.loginError) onDone();
  }, [stage, data, onDone]);
  const start = async () => {
    setStage("opening");
    try {
      await api("/api/browser/login", { method: "POST" });
      setStage("waiting");
      await mutate();
    } catch (err) {
      setStage("initial");
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };
  return <DialogContent>
    <DialogHeader><DialogTitle>{stage === "waiting" ? t("fiLogin.waitingTitle") : t("fiLogin.title")}</DialogTitle><DialogDescription>{t("fiLogin.body")}</DialogDescription></DialogHeader>
    <ol className="flex flex-col gap-4 py-2 text-sm">
      {[t("fiLogin.step1"), t("fiLogin.step2"), t("fiLogin.step3")].map((text, index) => <li key={text} className="flex items-center gap-3"><span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary font-medium">{index + 1}</span>{text}</li>)}
    </ol>
    {stage === "waiting" && <p role="status" className="flex items-start gap-2 text-sm text-muted-foreground"><LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin" />{data?.loginError ?? t("fiLogin.waiting")}</p>}
    <DialogFooter><Button disabled={stage === "opening"} onClick={() => void start()}><ArrowUpRight />{stage === "opening" ? t("fiLogin.opening") : stage === "waiting" ? t("fiLogin.reopen") : t("fiLogin.go")}
</Button></DialogFooter>
  </DialogContent>;
}
