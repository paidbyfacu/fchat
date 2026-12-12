import { NextResponse, type NextRequest } from "next/server"
import { getDb } from "@/server/db"
import { verify } from "@/server/crypto"
import { env } from "@/server/env"
import { igApp, secrets } from "@/server/config"
import { exchangeCode, LoginError, saveGrant } from "@/server/meta-login"
import { SESSION_COOKIE, sessionUser } from "@/server/session"
import { seedDefaultAutomation } from "@/server/bootstrap"

// Meta comes back here with a code: code → token → the accounts it can act for → stored
// encrypted → each account is subscribed to webhooks. See server/meta-login.ts.
export async function GET(req: NextRequest) {
  const back = (q: string) => NextResponse.redirect(new URL(`/conectar?${q}`, req.url))
  const q = req.nextUrl.searchParams
  if (q.get("error")) return back("error=denied")

  const secret = await secrets.session()
  const user = await sessionUser(req.cookies.get(SESSION_COOKIE)?.value)
  if (!user) return NextResponse.redirect(new URL("/login", req.url))
  const state = q.get("state")
  if (!state || state !== req.cookies.get("ig_oauth_state")?.value || !verify(state, secret)) return back("error=state")

  const app = await igApp()
  if (!app) return back("error=config")
  try {
    const grant = await exchangeCode(app, q.get("code") ?? "", `${env.publicUrl()}/api/instagram/callback`, env.apiVersion())
    const db = await getDb()
    await saveGrant(db, user.id, grant, await secrets.tokenEncKey(), env.apiVersion(), fetch, (m, d) => console.log(m, d ?? ""))
    await seedDefaultAutomation(db)
    const res = back("connected=1")
    res.cookies.delete("ig_oauth_state")
    return res
  } catch (e) {
    if (e instanceof LoginError && e.reason === "noaccounts") return back("error=noaccounts")
    console.log("[connect] login failed", String(e))
    return back("error=exchange")
  }
}
