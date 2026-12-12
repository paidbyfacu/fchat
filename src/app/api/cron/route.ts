import { after, connection, NextResponse, type NextRequest } from "next/server"
import { safeEqual } from "@/server/crypto"
import { env } from "@/server/env"
import { getDb } from "@/server/db"
import { bootstrap, chainAlive, originCandidates, runCycle, wakeTokenOk } from "@/server/worker"

export const maxDuration = 60

// Called by the Vercel cron or an external one: pending retries, stuck runs and
// tokens about to expire. With CRON_SECRET only whoever sends it gets in. Without
// it anyone can call it, but it runs at most once every 10 minutes.
export async function GET(req: NextRequest) {
  await connection() // always at request time, never at build: without a secret it reads nothing from the request
  const secret = env.cronSecret()
  if (secret) {
    if (!safeEqual(req.headers.get("authorization"), `Bearer ${secret}`)) return new NextResponse("forbidden", { status: 403 })
  } else if (!(await claimSlot())) {
    return NextResponse.json({ ok: true, skipped: "ran less than 10 minutes ago" })
  }
  if (req.nextUrl.searchParams.has("pulse")) return pulse(req)
  await bootstrap()
  const r = await runCycle({ expire: true, refresh: true, drainMs: 40_000, origins: originCandidates(req) })
  return NextResponse.json({ ok: true, ...r })
}

// /api/cron?pulse: for an external cron that calls every minute, so the queue keeps going
// out when Vercel cuts the wake-up chain and nobody comments. It answers right away, because
// those services give up after about 30 s, and drains after. If a link of the chain is
// already draining it does nothing, and with nothing due soon the cycle ends at once.
function pulse(req: NextRequest) {
  const origins = originCandidates(req)
  after(async () => {
    if (await chainAlive()) return
    await bootstrap()
    await runCycle({ drainMs: 40_000, origins }).catch((e) => console.log("[pulse] cycle failed", String(e)))
  })
  return NextResponse.json({ ok: true, pulse: true }, { status: 202 })
}

// A link of the wake-up chain, see worker.ts: only FChat itself calls it, with a token
// signed with the session secret. It answers right away and drains the queue after.
export async function POST(req: NextRequest) {
  if (!(await wakeTokenOk(req.headers.get("x-fchat-wake")))) return new NextResponse("forbidden", { status: 403 })
  let since = Date.now()
  try {
    const b = (await req.json()) as { since?: unknown }
    if (typeof b.since === "number" && b.since <= since) since = b.since
  } catch {}
  const origins = originCandidates(req)
  after(async () => {
    await bootstrap()
    await runCycle({ drainMs: 40_000, wakeSince: since, origins }).catch((e) => console.log("[wake] cycle failed", String(e)))
  })
  return NextResponse.json({ ok: true }, { status: 202 })
}

/** Claims the turn of the secretless cron: true if 10 minutes have passed since the last one. */
async function claimSlot(): Promise<boolean> {
  const rows = await (await getDb()).query(
    `insert into app_settings (key, value) values ('cron_last_open', now()::text)
     on conflict (key) do update set value = excluded.value, updated_at = now()
       where app_settings.updated_at < now() - interval '10 minutes'
     returning key`,
  )
  return rows.length > 0
}
