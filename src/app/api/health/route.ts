import { connection, NextResponse, type NextRequest } from "next/server"
import { getDb } from "@/server/db"
import { probeAnswer } from "@/server/worker"

// Public: only says whether the app and the database respond, with no numbers or error details.
// With ?probe= it also signs that value, so the wake-up chain can tell its own address apart
// from someone else's; the signature uses its own prefix and opens nothing.
export async function GET(req: NextRequest) {
  await connection() // always at request time, never at build
  try {
    const db = await getDb()
    await db.query(`select 1`)
    const probe = req.nextUrl.searchParams.get("probe")
    if (probe && /^[\w-]{8,64}$/.test(probe)) return NextResponse.json({ ok: true, probe: await probeAnswer(probe) })
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.log("[health] the database does not respond", String(e))
    return NextResponse.json({ ok: false }, { status: 500 })
  }
}
