// The worker. On a computer or your own server it lives inside the Next process,
// started by instrumentation.ts, and runs a cycle every 2 seconds.
// On Vercel there is no long-running process: the webhook runs the cycle right after
// responding, with after(), and /api/cron runs it now and then for retries, stuck
// runs and token renewal.

import { createHmac, randomBytes } from "node:crypto"
import { getDb } from "./db"
import { decrypt, encrypt, safeEqual } from "./crypto"
import { env } from "./env"
import { getSetting, secrets, setSetting } from "./config"
import { httpInstagram, isFacebookToken } from "./instagram"
import { importAccountFromEnv, ensureOwner, seedDefaultAutomation } from "./bootstrap"
import { expireStaleRuns, hasHeldRuns, nextDueInMs, processPending, repackLines, resumeDueRuns } from "./engine/engine"

type WorkerState = { started: boolean; busy: boolean; lastExpire: number; lastRefresh: number }
const g = globalThis as unknown as { __worker?: WorkerState; __boot?: Promise<void> }

const log = (msg: string, data?: unknown) => console.log(`[worker] ${msg}`, data ?? "")

async function deps() {
  const gap = env.privateReplyGap()
  return {
    db: await getDb(),
    ig: httpInstagram(env.apiVersion()),
    encKey: await secrets.tokenEncKey(),
    log,
    caps: env.privateReplyCaps(),
    // 0.2 to 0.9 s before each private reply: bursts look less like a bot and nobody notices
    jitter: () => 200 + Math.random() * 700,
    // 1 to 8 s between private replies by default: a steady, irregular pace like a person's;
    // when people are waiting, the hourly cap spread over the hour sets a longer one
    gap: () => (gap.min + Math.random() * (gap.max - gap.min)) * 1000,
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function refreshTokens() {
  const d = await deps()
  const due = await d.db.query<{ id: string; username: string; access_token_enc: Uint8Array }>(
    `select id, username, access_token_enc from ig_accounts
     where status = 'ok' and token_expires_at < now() + interval '15 days'`,
  )
  for (const a of due) {
    const token = decrypt(a.access_token_enc, d.encKey)
    // Unified Login tokens cannot be renewed: when one is about to expire, the dashboard asks to reconnect
    if (isFacebookToken(token)) continue
    try {
      const r = await d.ig.refreshToken(token)
      await d.db.query(
        `update ig_accounts set access_token_enc = $2, token_expires_at = now() + make_interval(secs => $3) where id = $1`,
        [a.id, encrypt(r.access_token, d.encKey), r.expires_in],
      )
      log("token renewed", a.username)
    } catch (e) {
      log("could not renew the token", { account: a.username, error: String(e) })
    }
  }
}

/** Owner user, account from IG_ACCESS_TOKEN and sample automation. Once per process. */
export function bootstrap(): Promise<void> {
  g.__boot ??= (async () => {
    const d = await deps()
    await ensureOwner(d.db)
    await importAccountFromEnv(d.db, d.ig).catch((e) => log("account import failed", String(e)))
    await seedDefaultAutomation(d.db)
  })().catch((e) => {
    g.__boot = undefined // so the next attempt tries again
    throw e
  })
  return g.__boot
}

/**
 * A full cycle. Slow tasks only when asked for. With drainMs it keeps going while there are
 * events or due runs, up to that time: after a reel with many comments, a single webhook or
 * the cron empties the queue as fast as Meta allows, without waiting for more comments.
 */
export async function runCycle(
  opts: { expire?: boolean; refresh?: boolean; drainMs?: number; wakeSince?: number; origins?: string[] } = {},
) {
  const until = Date.now() + (opts.drainMs ?? 0)
  const d = { ...(await deps()), deadline: opts.drainMs ? until : undefined }
  // the line goes out at the pace of the caps in force, also right after the slow exit ends
  await repackLines(d).catch((e) => log("line repack failed", String(e)))
  let processed = 0
  for (;;) {
    const events = await processPending(d)
    const resumed = await resumeDueRuns(d)
    processed += events
    const left = until - Date.now()
    if (left <= 0) break
    if (events || resumed) continue
    // nothing due right now: if the next one comes before the end, it waits for it here,
    // so the line of the cap keeps going out without waiting for another comment
    const next = await nextDueInMs(d.db)
    if (next !== null && next < left) {
      await sleep(Math.max(next, 200))
      continue
    }
    // a link of the wake-up chain stays open until the end of its turn and hands over
    if (opts.wakeSince !== undefined) await sleep(left)
    break
  }
  const expired = opts.expire ? await expireStaleRuns(d.db) : 0
  if (opts.refresh) await refreshTokens()
  if (isServerless()) await keepAwake(opts.wakeSince, opts.origins).catch((e) => log("wake-up failed", String(e)))
  return { processed, expired }
}

// ─── wake-up chain ───────────────────────────────────────────────────────
// On Vercel nothing runs between webhooks, and the cron runs once a day. When there are
// people waiting for Meta, for the cap or for a retry, a chain of short calls to
// /api/cron keeps the queue awake until they all get their message: each link drains for
// about 40 s and calls the next one. A lease makes sure there is only one chain, and it
// stops alone when nobody is waiting, after 6 hours, or if the next wait is longer than 3 hours;
// from there the webhooks and the daily cron take over.

const WAKE_LEASE = "wake_lease"
const WAKE_MAX_MS = 6 * 3600_000

const WAKE_BASE = "wake_base"
const WAKE_TOKEN_TTL = 120_000

/**
 * Vercel answers 508 Loop Detected when a function keeps calling itself. That cuts the chain:
 * it is not retried, the checked address is kept, and no new chain starts for 15 minutes.
 * Meanwhile each webhook still drains the queue.
 */
const WAKE_BLOCKED = "wake_blocked_until"
const WAKE_BLOCK_MS = 15 * 60_000

async function wakeBlocked(): Promise<boolean> {
  const v = (await getSetting(WAKE_BLOCKED))?.value
  return Boolean(v) && Date.parse(v!) > Date.now()
}

/** True while a link of the wake-up chain holds the lease: the queue is already being drained. */
export async function chainAlive(): Promise<boolean> {
  const v = (await getSetting(WAKE_LEASE))?.value
  return Boolean(v) && Date.parse(v!) > Date.now()
}

const sign = async (msg: string) => createHmac("sha256", await secrets.session()).update(msg).digest("base64url")

/**
 * Token of the calls of the chain to itself: time and signature with the session secret.
 * It is only valid for 2 minutes, so a token that ends up somewhere else is useless soon.
 */
export async function wakeToken(t = Date.now()): Promise<string> {
  return `${t}.${await sign(`fchat-wake2:${t}`)}`
}

export async function wakeTokenOk(value: string | null): Promise<boolean> {
  const t = Number(value?.split(".")[0])
  if (!Number.isSafeInteger(t) || Math.abs(Date.now() - t) > WAKE_TOKEN_TTL) return false
  return safeEqual(value, await wakeToken(t))
}

/** Answer of /api/health to a probe: proves the address is this FChat without revealing anything. */
export const probeAnswer = (nonce: string) => sign(`fchat-probe:${nonce}`)

/**
 * Addresses a request may have come in through. On Vercel the headers the function sees
 * can name another domain, even another person's project, so none is trusted as is:
 * wakeBase checks each one with a probe before sending it anything.
 */
export function originCandidates(req: { headers: Headers; nextUrl: { origin: string } }): string[] {
  const hosts = ["x-forwarded-host", "host", "x-vercel-deployment-url"].flatMap(
    (h) => req.headers.get(h)?.split(",").map((s) => s.trim()) ?? [],
  )
  const urls = [...hosts.map((h) => (h.startsWith("http") ? h : `https://${h}`)), req.nextUrl.origin]
  return [...new Set(urls.filter((u) => u.startsWith("https://")).map((u) => u.replace(/\/$/, "")))]
}

async function isThisFchat(base: string): Promise<boolean> {
  const nonce = randomBytes(12).toString("base64url")
  try {
    const r = await fetch(`${base}/api/health?probe=${nonce}`, { redirect: "manual", signal: AbortSignal.timeout(4000) })
    if (!r.ok) return false
    const b = (await r.json()) as { probe?: unknown }
    return typeof b.probe === "string" && safeEqual(b.probe, await probeAnswer(nonce))
  } catch {
    return false
  }
}

const gw = globalThis as unknown as { __wakeMiss?: number }

/**
 * Where FChat calls itself: the address already checked, PUBLIC_URL or the production
 * domain if Vercel exposes them, or one of the request's addresses. Only one that answers
 * the probe with this secret is used, and it is remembered. Without one there is no chain.
 */
async function wakeBase(origins: string[]): Promise<string | null> {
  const saved = (await getSetting(WAKE_BASE))?.value
  if (saved) return saved
  if (gw.__wakeMiss && Date.now() - gw.__wakeMiss < 10 * 60_000) return null
  const fromEnv = process.env.PUBLIC_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL ? [env.publicUrl()] : []
  const list = [...new Set([...fromEnv, ...origins].filter((u) => u.startsWith("https://")))]
  for (const base of list) {
    if (await isThisFchat(base)) {
      await setSetting(WAKE_BASE, base)
      log("wake-up address checked", base)
      return base
    }
  }
  gw.__wakeMiss = Date.now()
  log("wake-up skipped: none of these addresses is this FChat", list)
  return null
}

async function keepAwake(since?: number, origins: string[] = []) {
  const db = await getDb()
  const chained = since !== undefined
  const tooLong = chained && Date.now() - since > WAKE_MAX_MS
  if (tooLong || (await wakeBlocked()) || !(await hasHeldRuns(db))) {
    if (tooLong) log("wake-up chain stopped after 6 hours; webhooks and the cron take over")
    if (chained) await releaseLease()
    return
  }
  // the chain renews its own lease; anyone else only starts one if none is alive
  const lease = new Date(Date.now() + 90_000).toISOString()
  const rows = await db.query(
    `insert into app_settings (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value, updated_at = now()
       where $3::boolean or app_settings.value::timestamptz < now()
     returning key`,
    [WAKE_LEASE, lease, chained],
  )
  if (!rows.length) return
  const base = await wakeBase(origins)
  if (!base) return releaseLease()
  const url = `${base}/api/cron`
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "x-fchat-wake": await wakeToken(), "content-type": "application/json" },
        redirect: "manual",
        body: JSON.stringify({ since: since ?? Date.now() }),
        signal: AbortSignal.timeout(5000),
      })
      if (r.ok) return
      if (r.status === 508) {
        const until = new Date(Date.now() + WAKE_BLOCK_MS).toISOString()
        await setSetting(WAKE_BLOCKED, until)
        log("wake-up chain cut by Vercel loop detection (508); webhooks take over", { until })
        return releaseLease()
      }
      log("wake-up rejected", { status: r.status, url })
    } catch (e) {
      log("wake-up call failed", { error: String(e), url })
    }
    await sleep(1000)
  }
  // so the next webhook or the cron can start the chain again, checking the address again
  await setSetting(WAKE_BASE, "")
  await releaseLease()
}

async function releaseLease() {
  await (await getDb()).query(`update app_settings set value = '1970-01-01T00:00:00Z', updated_at = now() where key = $1`, [WAKE_LEASE])
}

export async function tick() {
  const s = (g.__worker ??= { started: false, busy: false, lastExpire: 0, lastRefresh: Date.now() })
  if (s.busy) return
  s.busy = true
  try {
    const now = Date.now()
    const expire = now - s.lastExpire > 10 * 60_000
    const refresh = now - s.lastRefresh > 60 * 60_000
    if (expire) s.lastExpire = now
    if (refresh) s.lastRefresh = now
    await runCycle({ expire, refresh })
  } catch (e) {
    log("cycle failed", String(e))
  } finally {
    s.busy = false
  }
}

export function kick() {
  void tick()
}

/** On Vercel each function lives briefly: no interval, only startup. */
export const isServerless = () => !!process.env.VERCEL

export async function startWorker() {
  await bootstrap()
  if (isServerless() || g.__worker?.started) return
  g.__worker = { started: true, busy: false, lastExpire: 0, lastRefresh: Date.now() }
  setInterval(tick, 2000).unref()
  log("ready")
}
