"use client"

import { useTransition } from "react"
import { toast } from "sonner"
import { ArrowUpToLineIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useT } from "@/components/i18n"
import { fmt } from "@/lib/i18n/locale"
import { prioritizeMediaAction } from "./actions"

/** Moves everyone waiting for this post to the front of the queue, once per click. */
export function PrioritizeButton({ mediaId }: { mediaId: string }) {
  const t = useT().t.queue
  const [pending, start] = useTransition()
  const run = () =>
    start(async () => {
      try {
        const n = await prioritizeMediaAction(mediaId)
        if (n) toast.success(n === 1 ? t.prioritizedOne : fmt(t.prioritizedMany, { n }))
        else toast.info(t.prioritizeNone)
      } catch {
        toast.error(t.prioritizeError)
      }
    })
  return (
    <Button type="button" onClick={run} disabled={pending}>
      <ArrowUpToLineIcon aria-hidden />
      {t.prioritize}
    </Button>
  )
}
