import Link from "next/link"
import type { ReactNode } from "react"
import { CircleAlertIcon, CircleCheckIcon, GaugeIcon, TimerIcon, UnplugIcon } from "lucide-react"
import { timeAgo } from "@/lib/format"
import { getMessages } from "@/lib/i18n"
import { fmt, type Locale } from "@/lib/i18n/locale"
import { cn } from "@/lib/utils"
import type { AccountSendStatus, SentMessage } from "@/server/queue"

type Tone = "bad" | "warn" | "ok"

const TONE: Record<Tone, string> = {
  bad: "bg-destructive/10 text-destructive",
  warn: "bg-brand-subtle text-on-brand-subtle",
  ok: "bg-success/10 text-success",
}

/** One card per account: whether Meta is holding sends, since when, the next try and the last sends. */
export function MetaStatus({ statuses, locale, now }: { statuses: AccountSendStatus[]; locale: Locale; now: Date }) {
  const all = getMessages(locale)
  const t = all.queue
  const ago = (d: Date | null) => (d ? timeAgo(d, locale, now) : "—")
  const next = (d: Date) => (d > now ? timeAgo(d, locale, now) : t.nextTryDue)
  const who = (m: SentMessage | null) => (m?.username ? fmt(t.sentTo, { user: `@${m.username}` }) : "")
  // exact wait, not rounded like timeAgo: the page refreshes every few seconds
  const countdown = (d: Date) => {
    const s = Math.max(1, Math.ceil((d.getTime() - now.getTime()) / 1000))
    if (s < 60) return fmt(t.etaSeconds, { n: s })
    const m = Math.ceil(s / 60)
    return m < 60 ? fmt(t.inMinutes, { n: m }) : fmt(t.inHours, { h: Math.floor(m / 60), m: m % 60 })
  }

  return (
    <div className="grid grid-cols-1 gap-3">
      {statuses.map((s) => {
        const pr = s.privateReply
        const dm = s.dm
        const [tone, Icon, title, text]: [Tone, typeof CircleAlertIcon, string, string] = !s.connected
          ? ["bad", UnplugIcon, t.metaDisconnected, t.metaDisconnectedText]
          : pr
            ? ["bad", CircleAlertIcon, t.metaHeld, dm ? t.metaHeldBothText : t.metaHeldText]
            : dm
              ? ["bad", CircleAlertIcon, t.metaDmHeld, t.metaDmHeldText]
              : s.slowUntil
                ? ["warn", GaugeIcon, t.metaSlow, fmt(t.metaSlowText, { when: timeAgo(s.slowUntil, locale, now) })]
                : ["ok", CircleCheckIcon, t.metaOk, t.metaOkText]
        const held = pr ?? dm
        const facts: [string, ReactNode][] = []
        if (held) {
          facts.push([t.heldSince, held.since ? ago(held.since) : t.heldSinceUnknown])
          facts.push([t.nextTry, next(held.until)])
          facts.push([t.failedTries, String(held.strikes || 1)])
          if (held.lastTry) facts.push([t.lastTry, ago(held.lastTry)])
        }
        const last = (label: string, m: SentMessage | null) =>
          facts.push([
            label,
            m ? (
              <>
                {ago(m.at)} {who(m)}
                {m.automation && m.automationId && (
                  <>
                    {" · "}
                    <Link href={`/automations/${m.automationId}`} className="hover:underline">
                      {m.automation}
                    </Link>
                  </>
                )}
              </>
            ) : (
              t.never
            ),
          ])
        last(t.lastPrivateReply, s.lastPrivateReply)
        last(t.lastDm, s.lastDm)
        facts.push([t.sentLastHour, fmt(t.ofCap, { n: s.privateRepliesLastHour, cap: s.hourCap })])
        if (s.lineEnd) facts.push([t.lineEnd, timeAgo(s.lineEnd, locale, now)])
        const capFree = s.hourCapFreeAt

        return (
          <section key={s.accountId} aria-label={`${t.metaTitle} @${s.account}`} className="grid grid-cols-1 gap-4 rounded-md bg-card p-4 shadow-card">
            <div className="flex items-start gap-3">
              <span className={cn("grid size-10 shrink-0 place-items-center rounded-sm", TONE[tone])}>
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="grid min-w-0 gap-1">
                <p className="text-xs text-muted-foreground">
                  {t.metaTitle} · @{s.account}
                </p>
                <h2 className="text-base font-semibold">{title}</h2>
                <p className="text-sm text-muted-foreground">{text}</p>
              </div>
            </div>
            {capFree && (
              <div role="status" className="flex items-start gap-3 border-t pt-4">
                <span className={cn("grid size-10 shrink-0 place-items-center rounded-sm", TONE.warn)}>
                  <TimerIcon className="size-5" aria-hidden />
                </span>
                <div className="grid min-w-0 gap-1">
                  <p className="text-xs text-muted-foreground">{t.capTitle}</p>
                  <h2 className="text-base font-semibold">
                    {t.capReached} · {fmt(t.capResumes, { when: countdown(capFree) })}
                  </h2>
                  <p className="text-sm text-muted-foreground">{fmt(t.capReachedText, { n: s.privateRepliesLastHour, cap: s.hourCap })}</p>
                </div>
              </div>
            )}
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              {facts.map(([label, value]) => (
                <div key={label} className="grid min-w-0 gap-0.5">
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="truncate text-sm font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )
      })}
    </div>
  )
}

/** The last messages that went out, so the owner sees the queue moving. */
export function RecentSends({ sends, locale, now }: { sends: SentMessage[]; locale: Locale; now: Date }) {
  const t = getMessages(locale).queue
  return (
    <section aria-labelledby="ultimos-envios" className="grid grid-cols-1 content-start gap-3 rounded-md bg-card p-4 shadow-card">
      <h2 id="ultimos-envios" className="text-base font-semibold">
        {t.recentTitle}
      </h2>
      {sends.length ? (
        <ol className="grid grid-cols-1 gap-2">
          {sends.map((m, i) => (
            <li key={`${m.at.toISOString()}-${i}`} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">
                <span className="font-medium">{m.username ? `@${m.username}` : t.noUsername}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  {m.kind === "private_reply" ? t.kindPrivateReply : t.kindDm}
                  {m.automation ? ` · ${m.automation}` : ""}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(m.at, locale, now)}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">{t.recentEmpty}</p>
      )}
    </section>
  )
}
