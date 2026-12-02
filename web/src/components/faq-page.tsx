"use client"

import { useEffect, useState, useSyncExternalStore, type ComponentType } from "react"
import {
  Bell, BellOff, CardSim, Check, ChevronDown, CircleHelp, Clipboard, Clock, Copy, Gauge, Hourglass, Info, Key, Keyboard, Languages, Link2, Lock, Monitor, Moon, Pencil, Plug, Plus, RefreshCw, ScanFace, ScanSearch,
  Send, Server, Settings, ShieldAlert, ShieldCheck, Smartphone, Sun, Trash2, TriangleAlert, Undo2, Unplug, User, UserCheck, UserPlus, Wrench, X, ArrowLeftRight,
  ExternalLink,
} from "lucide-react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { IconTip, tipText } from "@/components/icon-tip"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { TabsTrigger } from "@/components/ui/tabs"
import { faqEntryFromHash } from "@/lib/faq-route"
import { useTranslation } from "@/lib/i18n"
import { FAQ_ENTRIES, TIP_DOC, TIP_ITEMS, type TipItem } from "@/lib/tips"

/** Icons for the icon keys in tips.ts, shown in the legend; add new keys here (a test checks). */
export const TIP_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  smartphone: Smartphone, gauge: Gauge, user: User, wrench: Wrench, sim: CardSim, key: Key, usercheck: UserCheck, userplus: UserPlus,
  shieldcheck: ShieldCheck, shieldalert: ShieldAlert, scanface: ScanFace, scansearch: ScanSearch, refresh: RefreshCw, plus: Plus,
  monitor: Monitor, languages: Languages, sun: Sun, moon: Moon, bell: Bell, belloff: BellOff, plug: Plug, unplug: Unplug, alert: TriangleAlert, hourglass: Hourglass,
  chevron: ChevronDown, pencil: Pencil, lock: Lock, send: Send, swap: ArrowLeftRight, check: Check, info: Info, settings: Settings,
  circlehelp: CircleHelp, copy: Copy, x: X, undo: Undo2, clipboard: Clipboard, link: Link2, trash: Trash2, server: Server, clock: Clock, keyboard: Keyboard,
  external: ExternalLink,
}

function subscribe(listener: () => void) {
  addEventListener("hashchange", listener)
  return () => removeEventListener("hashchange", listener)
}

function IconTable() {
  const { t } = useTranslation()
  return (
    <section className="flex flex-col gap-4 rounded-[20px] bg-card p-6 max-md:p-3" aria-labelledby="faq-icons-title">
      <h2 id="faq-icons-title" className="px-3 text-lg font-semibold">{t("faq.icons")}</h2>
      <Table data-testid="icon-table">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="h-auto w-16 px-3 py-2 text-[0.8125rem] text-muted-foreground">{t("faq.col.icon")}</TableHead>
            <TableHead className="h-auto px-3 py-2 text-[0.8125rem] text-muted-foreground">{t("faq.col.name")}</TableHead>
            <TableHead className="h-auto px-3 py-2 text-[0.8125rem] text-muted-foreground">{t("faq.col.desc")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {TIP_DOC.map((id) => {
            const item: TipItem = TIP_ITEMS[id]
            const Icon = TIP_ICONS[item.icon]
            const name = tipText(id, "N")
            return (
              <TableRow key={id} data-tip-id={id} className="align-top hover:bg-transparent">
                <TableCell className="px-3 py-2.5">
                  <span role="img" aria-label={name} className="inline-flex text-muted-foreground"><Icon className="size-[18px]" /></span>
                </TableCell>
                <TableCell className="whitespace-normal px-3 py-2.5 font-medium">{name}</TableCell>
                <TableCell className="whitespace-normal px-3 py-2.5 text-muted-foreground">{t(`tips.${id}.desc`)}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </section>
  )
}

export function FaqTab() {
  const { t } = useTranslation()
  const entry = useSyncExternalStore(subscribe, () => faqEntryFromHash(location.hash), () => null)
  const [open, setOpen] = useState<string[]>(() => (entry ? [entry] : []))
  const [seen, setSeen] = useState(entry)
  // A link naming an entry opens it and scrolls there; once the user collapses it, the same entry is not forced open again.
  if (entry !== seen) {
    setSeen(entry)
    if (entry) setOpen((cur) => (cur.includes(entry) ? cur : [...cur, entry]))
  }
  useEffect(() => {
    if (!entry) return
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
    document.getElementById(`faq-${entry}`)?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" })
  }, [entry])
  return (
    <div className="flex flex-col gap-6">
      <IconTable />
      <section className="flex flex-col gap-2 rounded-[20px] bg-card p-6 max-md:p-3" aria-labelledby="faq-q-title">
        <h2 id="faq-q-title" className="px-3 text-lg font-semibold">{t("faq.questions")}</h2>
        <Accordion multiple value={open} onValueChange={(value) => setOpen(value as string[])} data-testid="faq-list">
          {FAQ_ENTRIES.map((f) => (
            <AccordionItem key={f.id} value={f.id} id={`faq-${f.id}`} className="scroll-mt-6 px-3">
              <AccordionTrigger className="text-[0.9375rem]">{t(`faq.${f.id}.q`)}</AccordionTrigger>
              <AccordionContent className="text-muted-foreground">{t(`faq.${f.id}.a`)}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>
    </div>
  )
}
