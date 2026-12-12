// The queue: people FChat still owes the first message to, because Meta is holding
// private replies, the account's own pacing has them waiting their turn, or a send is
// being retried. The owner can see who they are and take them out by hand.

import type { Db } from "./db"
import type { InstagramClient } from "./instagram"
import { decrypt } from "./crypto"
import { SLOW_CAPS, sendStateKeys } from "./engine/engine"
import { env } from "./env"

export type QueueReason = "paused" | "capped" | "retry" | "processing"

export type QueueRow = {
  run_id: string
  automation_id: string
  automation: string
  account: string
  username: string | null
  igsid: string
  media_id: string | null
  comment: string | null
  commented_at: Date | null
  queued_at: Date
  resume_at: Date | null
  reason: QueueReason
  attempts: number
  /** Moved ahead with "Prioritize post" while it was waiting. */
  prioritized: boolean
}

/**
 * Active runs that have not delivered their first message yet: a comment whose private
 * reply has not gone out, or any run held or retrying a send. Oldest comment first,
 * the same order the queue sends them in.
 */
const PENDING = `
  from flow_runs r
  join automations a on a.id = r.automation_id
  join ig_accounts acc on acc.id = a.ig_account_id
  join contacts c on c.id = r.contact_id
  left join comment_events ce on ce.id = r.comment_event_id
  where acc.user_id = $1
    and r.status in ('running', 'waiting')
    and (ce.status = 'matched' or (r.waiting_for = 'time' and r.error is not null))`

/**
 * The queue in the order it goes out: what is being sent right now, then the account's own
 * line by turn, then retries by their next attempt, and last whoever Meta is holding, oldest
 * comment first, which is how they leave once Meta lets private replies through again.
 */
export async function listQueue(db: Db, userId: string, limit = 1000): Promise<{ rows: QueueRow[]; total: number }> {
  const [rows, [count]] = await Promise.all([
    db.query<QueueRow>(
      `select run_id, automation_id, automation, account, username, igsid, media_id, comment, commented_at,
              queued_at, resume_at, attempts, reason, priority_at is not null as prioritized
       from (
         select r.id as run_id, a.id as automation_id, a.name as automation, acc.username as account,
                coalesce(ce.username, c.username) as username, c.igsid,
                ce.media_id, ce.text as comment, ce.commented_at, r.created_at as queued_at,
                r.resume_at, r.attempts, r.priority_at, coalesce(ce.commented_at, r.created_at) as sort_at,
                case when r.error->>'capped' = 'true' then 'capped'
                     -- any other hold is Meta's: a pause, or the probe that just hit the limit
                     when r.error->>'held' = 'true' or r.error->>'paused' = 'true' then 'paused'
                     when r.error ? 'retry' then 'retry'
                     else 'processing' end as reason
         ${PENDING}
       ) q
       order by case reason when 'processing' then 0 when 'capped' then 1 when 'retry' then 2 else 3 end,
                case when reason in ('capped', 'retry') then resume_at end nulls last,
                -- once Meta lets sends through, the latest prioritized post leaves first
                priority_at desc nulls last, sort_at, queued_at
       limit $2`,
      [userId, limit],
    ),
    db.query<{ n: number }>(`select count(*)::int as n ${PENDING}`, [userId]),
  ])
  return { rows, total: count?.n ?? 0 }
}

/** A Meta pause on one kind of send: until when, since when, how many failed tries in a row. */
export type MetaPause = { until: Date; since: Date | null; strikes: number; lastTry: Date | null }

export type SentMessage = {
  at: Date
  kind: "private_reply" | "dm"
  username: string | null
  automation: string | null
  automationId: string | null
}

export type AccountSendStatus = {
  accountId: string
  account: string
  connected: boolean
  /** null when private replies are not paused */
  privateReply: MetaPause | null
  dm: MetaPause | null
  /** after a pause, private replies go out slowly until then */
  slowUntil: Date | null
  /** turn handed out last in the account's own line */
  lineEnd: Date | null
  privateRepliesLastHour: number
  /** own cap of private replies per hour in force now, lower while going out slowly */
  hourCap: number
  /** when the hourly cap is reached, the moment the next private reply can go out */
  hourCapFreeAt: Date | null
  lastPrivateReply: SentMessage | null
  lastDm: SentMessage | null
}

const SENT = `
  from messages m
  join contacts c on c.id = m.contact_id
  left join flow_runs r on r.id = m.run_id
  left join automations a on a.id = r.automation_id
  where m.direction = 'out' and m.sent_by = 'bot' and m.error is null`

const SENT_COLS = `m.created_at as at, case when m.kind = 'private_reply' then 'private_reply' else 'dm' end as kind,
  c.username, a.name as automation, a.id as automation_id`

type SentRow = { at: Date; kind: "private_reply" | "dm"; username: string | null; automation: string | null; automation_id: string | null }
const toSent = (r: SentRow | null | undefined): SentMessage | null =>
  r?.at ? { at: new Date(r.at), kind: r.kind, username: r.username, automation: r.automation, automationId: r.automation_id } : null

/**
 * How sending is going on each of the user's accounts: whether Meta is holding private replies
 * or DMs and since when, the slow exit after a pause, and the last messages that went out.
 */
export async function queueStatus(
  db: Db,
  userId: string,
  now = new Date(),
  caps: { perHour: number } = env.privateReplyCaps(),
): Promise<AccountSendStatus[]> {
  const accounts = await db.query<{ id: string; username: string; status: string }>(
    `select id, username, status from ig_accounts where user_id = $1 order by created_at`,
    [userId],
  )
  return Promise.all(
    accounts.map(async (acc) => {
      const k = sendStateKeys(acc.id)
      const [settings, [counts], [lastPr], [lastDm]] = await Promise.all([
        db.query<{ key: string; value: string; updated_at: Date }>(
          `select key, value, updated_at from app_settings where key = any($1)`,
          [Object.values(k)],
        ),
        db.query<{ n: number }>(
          `select count(*)::int as n from send_log
           where ig_account_id = $1 and kind = 'private_reply' and at > $2::timestamptz - interval '1 hour' and at <= $2`,
          [acc.id, now],
        ),
        db.query<SentRow>(`select ${SENT_COLS} ${SENT} and c.ig_account_id = $1 and m.kind = 'private_reply' order by m.created_at desc limit 1`, [acc.id]),
        db.query<SentRow>(
          `select ${SENT_COLS} ${SENT} and c.ig_account_id = $1 and m.kind not in ('private_reply', 'note') order by m.created_at desc limit 1`,
          [acc.id],
        ),
      ])
      const get = (key: string) => settings.find((s) => s.key === key)
      const date = (key: string) => {
        const v = get(key)?.value
        const d = v ? new Date(v) : null
        return d && !Number.isNaN(d.getTime()) ? d : null
      }
      const pause = (pausedKey: string, strikesKey: string, sinceKey: string): MetaPause | null => {
        const until = date(pausedKey)
        if (!until) return null
        const strikes = get(strikesKey)
        return {
          until,
          since: date(sinceKey),
          strikes: strikes ? Number(strikes.value) || 0 : 0,
          lastTry: strikes ? new Date(strikes.updated_at) : null,
        }
      }
      const slow = date(k.slow)
      const tail = date(k.tail)
      const slowNow = !!slow && slow > now
      // the same cap takeSlot uses: while going out slowly the lower one wins
      const hourCap = slowNow ? Math.min(caps.perHour, SLOW_CAPS.perHour) : caps.perHour
      const sent = counts?.n ?? 0
      let hourCapFreeAt: Date | null = null
      if (sent >= hourCap) {
        // a slot frees up when the oldest send that keeps the count at the cap turns an hour old
        const [oldest] = await db.query<{ at: Date }>(
          `select at from send_log
           where ig_account_id = $1 and kind = 'private_reply' and at > $2::timestamptz - interval '1 hour' and at <= $2
           order by at offset $3 limit 1`,
          [acc.id, now, sent - hourCap],
        )
        if (oldest) hourCapFreeAt = new Date(new Date(oldest.at).getTime() + 3_600_000)
      }
      return {
        accountId: acc.id,
        account: acc.username,
        connected: acc.status === "ok",
        privateReply: pause(k.pausedPrivate, k.strikesPrivate, k.sincePrivate),
        dm: pause(k.pausedDm, k.strikesDm, k.sinceDm),
        slowUntil: slowNow ? slow : null,
        lineEnd: tail && tail > now ? tail : null,
        privateRepliesLastHour: sent,
        hourCap,
        hourCapFreeAt,
        lastPrivateReply: toSent(lastPr),
        lastDm: toSent(lastDm),
      }
    }),
  )
}

/** The last messages FChat sent, private replies and flow DMs, newest first. */
export async function recentSends(db: Db, userId: string, limit = 8): Promise<SentMessage[]> {
  const rows = await db.query<SentRow>(
    `select ${SENT_COLS} ${SENT} and m.kind <> 'note'
       and c.ig_account_id in (select id from ig_accounts where user_id = $1)
     order by m.created_at desc limit $2`,
    [userId, limit],
  )
  return rows.map((r) => toSent(r)!)
}

export async function queueCount(db: Db, userId: string): Promise<number> {
  const [r] = await db.query<{ n: number }>(`select count(*)::int as n ${PENDING}`, [userId])
  return r?.n ?? 0
}

/**
 * Takes runs out of the queue: the run ends cancelled and its comment is flagged as
 * removed, so FChat never sends to that person for that comment. Only runs of the user's own
 * accounts that are still pending. Returns how many were removed.
 */
export async function removeFromQueue(db: Db, userId: string, runIds: string[]): Promise<number> {
  const ids = [...new Set(runIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))]
  if (!ids.length) return 0
  return db.tx(async (q) => {
    const done = await q.query<{ id: string; comment_event_id: string | null }>(
      `update flow_runs r
       set status = 'cancelled', waiting_for = null, resume_at = null, finished_at = now(),
           error = jsonb_build_object('message', 'removed from the queue by hand', 'removed', true)
       from automations a, ig_accounts acc
       where r.id = any($2::uuid[]) and a.id = r.automation_id and acc.id = a.ig_account_id
         and acc.user_id = $1 and r.status in ('running', 'waiting')
       returning r.id, r.comment_event_id`,
      [userId, ids],
    )
    // the comment stays "matched" on purpose: it keeps its slot in one_reply_per_person_per_post,
    // so if the person comments again on that post FChat still does not answer
    const events = done.map((r) => r.comment_event_id).filter((id): id is string => Boolean(id))
    if (events.length) {
      await q.query(
        `update comment_events
         set error = jsonb_build_object('message', 'removed from the queue by hand', 'removed', true), updated_at = now()
         where id = any($1::uuid[])`,
        [events],
      )
    }
    return done.length
  })
}

/**
 * Moves everyone waiting for this post to the front of the queue, once: the people in the
 * queue right now, not whoever comments later. Among runs that are due the engine takes the
 * latest stamp first, so whoever Meta holds leaves in this order once it lets sends through.
 * In the account's own line the turns already handed out are shuffled, never added: the
 * post's runs take the earliest turns and the rest keep their order after them, so the line
 * ends at the same time. Returns how many people were moved ahead.
 */
export async function prioritizeMedia(db: Db, userId: string, mediaId: string, now = new Date()): Promise<number> {
  if (!mediaId || mediaId.length > 64) return 0
  return db.tx(async (q) => {
    const stamped = await q.query<{ id: string; account_id: string }>(
      `update flow_runs r set priority_at = $3
       from automations a, ig_accounts acc, comment_events ce
       where a.id = r.automation_id and acc.id = a.ig_account_id and ce.id = r.comment_event_id
         and acc.user_id = $1 and ce.media_id = $2 and r.status in ('running', 'waiting')
         and (ce.status = 'matched' or (r.waiting_for = 'time' and r.error is not null))
       returning r.id, acc.id as account_id`,
      [userId, mediaId, now],
    )
    const ahead = new Set(stamped.map((r) => r.id))
    for (const account of new Set(stamped.map((r) => r.account_id))) {
      const line = await q.query<{ id: string; resume_at: Date }>(
        `select r.id, r.resume_at from flow_runs r join automations a on a.id = r.automation_id
         where a.ig_account_id = $1 and r.status = 'waiting' and r.waiting_for = 'time'
           and r.resume_at is not null and r.error->>'capped' = 'true'
         order by r.resume_at, r.started_at
         for update of r`,
        [account],
      )
      const turns = line.map((r) => r.resume_at)
      const order = [...line.filter((r) => ahead.has(r.id)), ...line.filter((r) => !ahead.has(r.id))]
      const moved = order.flatMap((r, i) => (r.id === line[i].id ? [] : [{ id: r.id, at: turns[i] }]))
      if (moved.length) {
        await q.query(
          `update flow_runs r set resume_at = v.at
           from unnest($1::uuid[], $2::timestamptz[]) as v(id, at) where r.id = v.id`,
          [moved.map((m) => m.id), moved.map((m) => m.at)],
        )
      }
    }
    return stamped.length
  })
}

export type QueueMedia = { id: string; caption: string; thumbnail: string | null; permalink: string | null; kind: "reel" | "post" | "carousel" }

const mediaCache = new Map<string, { at: number; m: QueueMedia | null }>()
const MEDIA_TTL = 30 * 60_000

/**
 * Caption, thumbnail and link of each post in the queue, read from Instagram with the
 * account's token and kept in memory for half an hour. A post that cannot be read comes
 * back as null and the page shows its id instead.
 */
export async function queueMedia(
  db: Db,
  ig: InstagramClient,
  encKey: string,
  userId: string,
  mediaIds: string[],
): Promise<Record<string, QueueMedia | null>> {
  const out: Record<string, QueueMedia | null> = {}
  const missing: string[] = []
  for (const id of new Set(mediaIds)) {
    const hit = mediaCache.get(id)
    if (hit && Date.now() - hit.at < MEDIA_TTL) out[id] = hit.m
    else missing.push(id)
  }
  if (!missing.length) return out
  const tokens = await db.query<{ media_id: string; access_token_enc: Uint8Array }>(
    `select distinct on (ce.media_id) ce.media_id, acc.access_token_enc
     from comment_events ce join ig_accounts acc on acc.id = ce.ig_account_id
     where acc.user_id = $1 and ce.media_id = any($2::text[])`,
    [userId, missing],
  )
  await Promise.all(
    tokens.map(async ({ media_id, access_token_enc }) => {
      try {
        const m = await ig.getMedia(decrypt(access_token_enc, encKey), media_id)
        const info: QueueMedia = {
          id: media_id,
          caption: m.caption?.slice(0, 140) ?? "",
          thumbnail: (m.media_type === "VIDEO" ? m.thumbnail_url : m.media_url) ?? null,
          permalink: m.permalink ?? null,
          kind: m.media_product_type === "REELS" ? "reel" : m.media_type === "CAROUSEL_ALBUM" ? "carousel" : "post",
        }
        mediaCache.set(media_id, { at: Date.now(), m: info })
        out[media_id] = info
      } catch {
        out[media_id] = null
      }
    }),
  )
  return out
}
