import { connection, NextResponse, type NextRequest } from "next/server"
import { sign } from "@/server/crypto"
import { env } from "@/server/env"
import { igApp, secrets } from "@/server/config"
import { authorizeUrl } from "@/server/meta-login"

// Starts the login: Instagram Login or, with Unified Login, Facebook Login for Business.
// The signed state keeps another site from completing the connection on your behalf.
export async function GET(req: NextRequest) {
  await connection() // always at request time, never at build
  const app = await igApp().catch(() => null)
  if (!app) return NextResponse.redirect(new URL("/conectar?error=config", req.url))
  const secret = await secrets.session()
  const state = sign({ exp: Date.now() + 10 * 60_000, n: crypto.randomUUID() }, secret)
  const url = authorizeUrl(app, `${env.publicUrl()}/api/instagram/callback`, state, env.apiVersion())
  const res = NextResponse.redirect(url)
  res.cookies.set("ig_oauth_state", state, { httpOnly: true, sameSite: "lax", secure: env.isProd, maxAge: 600, path: "/" })
  return res
}
