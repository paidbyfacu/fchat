import Link from "next/link"
import { Suspense } from "react"
import { HourglassIcon, MessageCircleIcon } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"
import { EmptyState } from "@/components/mc/feedback"
import { Page, PageHeader } from "@/components/mc/page-header"
import { StatTile } from "@/components/mc/stats"
import { timeAgo } from "@/lib/format"
import { fmt } from "@/lib/i18n/locale"
import { cn } from "@/lib/utils"
import { secrets } from "@/server/config"
import { getDb } from "@/server/db"
import { env } from "@/server/env"
import { getT, pageTitle } from "@/server/i18n"
import { httpInstagram } from "@/server/instagram"
import { listQueue, queueMedia, queueStatus, recentSends, type QueueMedia, type QueueReason } from "@/server/queue"
import { requireUser } from "@/server/session"
import { AutoRefresh } from "../inbox/inbox-client"
import { LiveStamp } from "./live-stamp"
import { MetaStatus, RecentSends } from "./meta-status"
import { PrioritizeButton } from "./prioritize-button"
import { QueueTable, type QueueItem } from "./queue-table"

export const generateMetadata = pageTitle((t) => t.queue.title)

const DM = "dm"
const REFRESH_MS = 4000
const REASONS: QueueReason[] = ["paused", "capped", "retry", "processing"]

type Params = { reel?: string; estado?: string }

/** Post details from Instagram, but never more than a few seconds: the list matters more. */
async function mediaFor(userId: string, ids: string[]): Promise<Record<string, QueueMedia | null>> {
  if (!ids.length) return {}
  const db = await getDb()
  const load = queueMedia(db, httpInstagram(env.apiVersion()), await secrets.tokenEncKey(), userId, ids).catch(() => ({}))
  return Promise.race([load, new Promise<Record<string, QueueMedia | null>>((r) => setTimeout(() => r({}), 4000))])
}

/** The queue URL with these filters; an empty value drops that filter. */
function href(p: Params) {
  const q = new URLSearchParams()
  if (p.reel) q.set("reel", p.reel)
  if (p.estado) q.set("estado", p.estado)
  const s = q.toString()
  return s ? `/cola?${s}` : "/cola"
}

async function Queue({ searchParams }: { searchParams: Promise<Params> }) {
  const [user, { locale, t: all }, params] = await Promise.all([requireUser(), getT(), searchParams])
  const t = all.queue
  const reel = params.reel || undefined
  const estado = REASONS.includes(params.estado as QueueReason) ? (params.estado as QueueReason) : undefined
  const kind = { reel: all.ui.kindReel, post: all.ui.kindPost, carousel: all.ui.kindCarousel }
  const db = await getDb()
  const now = new Date()
  const [{ rows, total }, statuses, sends] = await Promise.all([listQueue(db, user.id), queueStatus(db, user.id, now), recentSends(db, user.id)])

  const header = (
    <>
      <AutoRefresh every={REFRESH_MS} />
      <LiveStamp at={now.toISOString()} />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <MetaStatus statuses={statuses} locale={locale} now={now} />
        </div>
        <RecentSends sends={sends} locale={locale} now={now} />
      </div>
    </>
  )

  if (!total) {
    return (
      <>
        {header}
        <EmptyState icon={HourglassIcon} title={t.emptyTitle} description={t.emptyText} />
      </>
    )
  }

  const groups = new Map<string, number>()
  for (const r of rows) groups.set(r.media_id ?? DM, (groups.get(r.media_id ?? DM) ?? 0) + 1)
  const media = await mediaFor(user.id, [...groups.keys()].filter((k) => k !== DM))
  const postName = (id: string | null) => {
    if (!id) return t.viaDm
    const m = media[id]
    if (m?.caption) return m.caption.split("\n")[0].slice(0, 60)
    if (m) return kind[m.kind]
    return fmt(t.postFallback, { id: id.slice(-6) })
  }

  // a pause shows when Meta gets the next try, the same for every held run of that account
  const nextTry = new Map(statuses.map((s) => [s.account, s.privateReply?.until ?? null]))
  const when = (d: Date | null) => (d && d > now ? timeAgo(d, locale, now) : all.common.justNow)
  const eta = (d: Date | null) => {
    if (!d || d <= now) return t.etaNow
    const s = Math.round((d.getTime() - now.getTime()) / 1000)
    return s < 60 ? fmt(t.etaSeconds, { n: s }) : timeAgo(d, locale, now)
  }

  const counts: Record<QueueReason, number> = { paused: 0, capped: 0, retry: 0, processing: 0 }
  for (const r of rows) counts[r.reason]++
  const inReel = reel ? rows.filter((r) => (r.media_id ?? DM) === reel) : rows
  const reelCounts: Record<QueueReason, number> = { paused: 0, capped: 0, retry: 0, processing: 0 }
  for (const r of inReel) reelCounts[r.reason]++

  // the turn is the place in the whole queue, so it stays the same with any filter
  const items: QueueItem[] = rows.flatMap((r, i) => {
    if (reel && (r.media_id ?? DM) !== reel) return []
    if (estado && r.reason !== estado) return []
    const metaTry = nextTry.get(r.account) ?? r.resume_at
    return [
      {
        id: r.run_id,
        position: i + 1,
        username: r.username,
        comment: r.comment,
        post: postName(r.media_id),
        permalink: r.media_id ? (media[r.media_id]?.permalink ?? null) : null,
        automation: r.automation,
        automationId: r.automation_id,
        commented: timeAgo(r.commented_at ?? r.queued_at, locale, now),
        reason: r.reason,
        eta: r.reason === "paused" ? t.etaMeta : r.reason === "processing" ? t.etaNow : eta(r.resume_at),
        hint:
          r.reason === "paused"
            ? fmt(t.reasonPausedHint, { when: when(metaTry) })
            : r.reason === "retry"
              ? fmt(t.reasonRetryHint, { n: r.attempts + 1, when: when(r.resume_at) })
              : null,
        prioritized: r.prioritized,
      },
    ]
  })

  const reasonLabel: Record<QueueReason, string> = {
    paused: t.reasonPaused,
    capped: t.reasonCapped,
    retry: t.reasonRetry,
    processing: t.reasonProcessing,
  }
  const chip = (active: boolean) =>
    cn(
      "flex min-w-0 items-center gap-3 rounded-md bg-card p-2 pr-4 text-left shadow-card transition-colors hover:bg-muted",
      active && "ring-2 ring-primary",
    )
  const pill = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 rounded-sm px-3 py-1.5 text-sm transition-colors",
      active ? "bg-foreground text-background" : "bg-card text-foreground shadow-card hover:bg-muted",
    )

  return (
    <>
      {header}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <StatTile label={t.statTotal} value={total} />
        <StatTile label={t.statPaused} value={counts.paused} />
        <StatTile label={t.statCapped} value={counts.capped} />
        <StatTile label={t.statPosts} value={[...groups.keys()].filter((k) => k !== DM).length} />
      </div>

      <section aria-labelledby="por-publicacion" className="grid gap-3">
        <h2 id="por-publicacion" className="text-lg">
          {t.byPost}
        </h2>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <li>
            <Link href={href({ estado })} scroll={false} aria-current={!reel ? "page" : undefined} className={chip(!reel)}>
              <span className="grid size-12 shrink-0 place-items-center rounded-sm bg-muted">
                <HourglassIcon className="size-5 text-muted-foreground" aria-hidden />
              </span>
              <span className="grid min-w-0">
                <span className="truncate text-sm font-medium">{t.allPosts}</span>
                <span className="text-xs text-muted-foreground">{fmt(t.people, { n: rows.length })}</span>
              </span>
            </Link>
          </li>
          {[...groups.entries()].map(([id, n]) => {
            const m = id === DM ? null : media[id]
            return (
              <li key={id}>
                <Link href={href({ reel: id, estado })} scroll={false} aria-current={reel === id ? "page" : undefined} className={chip(reel === id)}>
                  <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted">
                    {m?.thumbnail ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.thumbnail} alt="" className="size-full object-cover" loading="lazy" />
                    ) : (
                      <MessageCircleIcon className="size-5 text-muted-foreground" aria-hidden />
                    )}
                  </span>
                  <span className="grid min-w-0">
                    <span className="truncate text-sm font-medium">{postName(id === DM ? null : id)}</span>
                    <span className="text-xs text-muted-foreground">{fmt(t.people, { n })}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
        {reel && reel !== DM && groups.has(reel) ? (
          <div className="flex flex-col gap-3 rounded-md bg-card p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
            <div className="grid min-w-0 gap-1">
              <p className="text-sm font-medium">{fmt(t.prioritizeTitle, { post: postName(reel) })}</p>
              <p className="text-sm text-muted-foreground">{fmt(t.prioritizeText, { n: groups.get(reel) ?? 0 })}</p>
            </div>
            <PrioritizeButton mediaId={reel} />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t.prioritizeHint}</p>
        )}
      </section>

      <nav aria-label={t.filterStatus} className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">{t.filterStatus}</span>
        <Link href={href({ reel })} scroll={false} aria-current={!estado ? "page" : undefined} className={pill(!estado)}>
          {t.filterAll} <span className="text-xs opacity-70">{inReel.length}</span>
        </Link>
        {REASONS.filter((r) => reelCounts[r] > 0 || estado === r).map((r) => (
          <Link key={r} href={href({ reel, estado: r })} scroll={false} aria-current={estado === r ? "page" : undefined} className={pill(estado === r)}>
            {reasonLabel[r]} <span className="text-xs opacity-70">{reelCounts[r]}</span>
          </Link>
        ))}
        {(reel || estado) && (
          <Link href="/cola" scroll={false} className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            {t.clearFilters}
          </Link>
        )}
      </nav>

      {items.length ? (
        <QueueTable rows={items} />
      ) : (
        <p className="rounded-md bg-card p-6 text-center text-sm text-muted-foreground shadow-card">{t.filterEmpty}</p>
      )}
      <p className="text-xs text-muted-foreground">
        {rows.length < total ? `${fmt(t.moreRows, { shown: rows.length, total })} ` : ""}
        {t.autoRefresh}
      </p>
    </>
  )
}

export default async function QueuePage({ searchParams }: PageProps<"/[lang]/cola">) {
  const t = (await getT()).t.queue
  return (
    <Page>
      <PageHeader title={t.title} description={t.description} />
      <Suspense fallback={<Skeleton className="h-96 bg-muted" />}>
        <Queue searchParams={searchParams as Promise<Params>} />
      </Suspense>
    </Page>
  )
}
