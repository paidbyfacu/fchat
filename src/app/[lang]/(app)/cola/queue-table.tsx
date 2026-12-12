"use client"

import Link from "next/link"
import { useState, useTransition } from "react"
import { toast } from "sonner"
import { CopyIcon, ExternalLinkIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useT } from "@/components/i18n"
import { fmt } from "@/lib/i18n/locale"
import { cn } from "@/lib/utils"
import type { QueueReason } from "@/server/queue"
import { removeFromQueueAction } from "./actions"

export type QueueItem = {
  id: string
  /** place in the whole queue, 1 goes out first */
  position: number
  username: string | null
  comment: string | null
  post: string
  permalink: string | null
  automation: string
  automationId: string
  commented: string
  reason: QueueReason
  eta: string
  hint: string | null
  prioritized: boolean
}

const REASON_STYLE: Record<QueueReason, string> = {
  paused: "bg-destructive/10 text-destructive",
  capped: "bg-brand-subtle text-on-brand-subtle",
  retry: "bg-muted text-foreground",
  processing: "bg-success/10 text-success",
}

export function QueueTable({ rows }: { rows: QueueItem[] }) {
  const { t: all } = useT()
  const t = all.queue
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [target, setTarget] = useState<string[] | null>(null)
  const [pending, start] = useTransition()
  const reasonLabel: Record<QueueReason, string> = {
    paused: t.reasonPaused,
    capped: t.reasonCapped,
    retry: t.reasonRetry,
    processing: t.reasonProcessing,
  }
  // rows that left the queue since the last refresh drop out of the selection
  const visible = new Set(rows.map((r) => r.id))
  const chosen = [...selected].filter((id) => visible.has(id))
  const everyone = rows.length > 0 && chosen.length === rows.length
  const name = (r: QueueItem) => (r.username ? `@${r.username}` : t.noUsername)

  function toggle(id: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function copy() {
    const list = (chosen.length ? rows.filter((r) => selected.has(r.id)) : rows).filter((r) => r.username).map((r) => `@${r.username}`)
    void navigator.clipboard.writeText(list.join("\n")).then(() => toast.success(t.copied))
  }

  function remove(ids: string[]) {
    start(async () => {
      try {
        const n = await removeFromQueueAction(ids)
        toast.success(n === 1 ? t.removedOne : fmt(t.removedMany, { n }))
        setSelected((prev) => new Set([...prev].filter((id) => !ids.includes(id))))
        setTarget(null)
      } catch {
        toast.error(t.removeError)
      }
    })
  }

  const one = target?.length === 1 ? rows.find((r) => r.id === target[0]) : undefined

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="outline" size="sm" onClick={copy}>
          <CopyIcon aria-hidden /> {t.copyUsers}
        </Button>
        <Button variant="destructive" size="sm" disabled={!chosen.length} onClick={() => setTarget(chosen)}>
          <XIcon aria-hidden /> {chosen.length ? fmt(t.removeSelected, { n: chosen.length }) : t.remove}
        </Button>
      </div>

      <div className="overflow-x-auto rounded-md bg-card shadow-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  aria-label={t.selectAll}
                  checked={everyone}
                  indeterminate={chosen.length > 0 && !everyone}
                  onCheckedChange={(on) => setSelected(on ? new Set(rows.map((r) => r.id)) : new Set())}
                />
              </TableHead>
              <TableHead className="w-14 text-right">{t.colPosition}</TableHead>
              <TableHead>{t.colUser}</TableHead>
              <TableHead>{t.colComment}</TableHead>
              <TableHead>{t.colPost}</TableHead>
              <TableHead>{t.colAutomation}</TableHead>
              <TableHead>{t.colCommented}</TableHead>
              <TableHead>{t.colStatus}</TableHead>
              <TableHead>{t.colEta}</TableHead>
              <TableHead>
                <span className="sr-only">{t.colActions}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id} data-state={selected.has(r.id) ? "selected" : undefined}>
                <TableCell>
                  <Checkbox
                    aria-label={fmt(t.selectRow, { user: name(r) })}
                    checked={selected.has(r.id)}
                    onCheckedChange={(on) => toggle(r.id, on)}
                  />
                </TableCell>
                <TableCell className="text-right font-mono text-sm tabular-nums text-muted-foreground">{r.position}</TableCell>
                <TableCell className="font-medium">
                  {r.username ? (
                    <a
                      href={`https://www.instagram.com/${encodeURIComponent(r.username)}/`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 hover:underline"
                    >
                      @{r.username} <ExternalLinkIcon className="size-3 text-muted-foreground" aria-hidden />
                    </a>
                  ) : (
                    <span className="text-muted-foreground">{t.noUsername}</span>
                  )}
                </TableCell>
                <TableCell className="max-w-64">
                  <span className="line-clamp-2 whitespace-normal">{r.comment ?? "—"}</span>
                </TableCell>
                <TableCell className="max-w-48">
                  {r.permalink ? (
                    <a href={r.permalink} target="_blank" rel="noreferrer" className="line-clamp-1 whitespace-normal hover:underline">
                      {r.post}
                    </a>
                  ) : (
                    <span className="line-clamp-1 whitespace-normal">{r.post}</span>
                  )}
                </TableCell>
                <TableCell>
                  <Link href={`/automations/${r.automationId}`} className="hover:underline">
                    {r.automation}
                  </Link>
                </TableCell>
                <TableCell className="text-muted-foreground">{r.commented}</TableCell>
                <TableCell>
                  <span className={cn("inline-block rounded-sm px-2 py-0.5 text-xs font-medium", REASON_STYLE[r.reason])}>{reasonLabel[r.reason]}</span>
                  {r.prioritized && <span className="ml-1.5 inline-block text-xs font-medium text-primary">{t.prioritizedTag}</span>}
                  {r.hint && <span className="block text-xs text-muted-foreground">{r.hint}</span>}
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">{r.eta}</TableCell>
                <TableCell className="text-right">
                  <Button variant="ghost" size="sm" onClick={() => setTarget([r.id])}>
                    <XIcon aria-hidden /> {t.remove}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={target !== null} onOpenChange={(o) => !o && !pending && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{one ? fmt(t.removeTitleOne, { user: name(one) }) : fmt(t.removeTitleMany, { n: target?.length ?? 0 })}</DialogTitle>
            <DialogDescription>{t.removeText}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>{all.common.cancel}</DialogClose>
            <Button variant="destructive" loading={pending} onClick={() => target && remove(target)}>
              {t.remove}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
