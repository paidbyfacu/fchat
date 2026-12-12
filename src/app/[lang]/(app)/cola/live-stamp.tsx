"use client"

import { useEffect, useState } from "react"
import { useT } from "@/components/i18n"
import { fmt } from "@/lib/i18n/locale"

/** "Live, updated N s ago": counts up every second from the moment the server rendered the page. */
export function LiveStamp({ at }: { at: string }) {
  const t = useT().t.queue
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  const s = Math.max(0, Math.round((now - new Date(at).getTime()) / 1000))
  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="off">
      <span className="relative flex size-2" aria-hidden>
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60 motion-reduce:hidden" />
        <span className="relative inline-flex size-2 rounded-full bg-success" />
      </span>
      <span className="font-medium text-foreground">{t.live}</span>
      <span suppressHydrationWarning>{fmt(t.updatedAgo, { n: s })}</span>
    </p>
  )
}
