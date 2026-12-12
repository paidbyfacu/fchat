// The two ways Meta lets an app connect an Instagram account:
// - Instagram Login: www.instagram.com/oauth/authorize, code → short token → 60-day token,
//   calls to graph.instagram.com. Installations set up before FChat 1.2 use it.
// - Unified Login, Facebook Login for Business with a configuration: www.facebook.com/dialog/oauth
//   with config_id, code → system-user token that never expires by default, calls to
//   graph.facebook.com. What Meta recommends for new apps; it needs a business portfolio.

import type { Db } from "./db"
import { encrypt } from "./crypto"
import type { IgAppConfig } from "./config"
import { facebookAccounts, httpInstagram, NEVER_EXPIRES_SEC, type IgAccountInfo } from "./instagram"

const IG_SCOPES = ["instagram_business_basic", "instagram_business_manage_messages", "instagram_business_manage_comments"]
/**
 * Permissions to tick in the Unified Login configuration. The Page ones let FChat use the token of
 * the Facebook Page linked to the Instagram account, which is the one Meta documents for messaging.
 */
export const UNIFIED_SCOPES = [
  "instagram_basic",
  "instagram_manage_comments",
  "instagram_manage_messages",
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_metadata",
]
export const WEBHOOK_FIELDS = ["comments", "messages", "messaging_postbacks"]

/** Where the person grants access: the Instagram login or, with Unified Login, the Facebook one. */
export function authorizeUrl(app: IgAppConfig, redirectUri: string, state: string, apiVersion: string): URL {
  if (app.mode === "unified" && app.configId) {
    // the permissions and the token type come from the configuration, not from a scope
    const url = new URL(`https://www.facebook.com/${apiVersion}/dialog/oauth`)
    url.searchParams.set("client_id", app.appId)
    url.searchParams.set("redirect_uri", redirectUri)
    url.searchParams.set("config_id", app.configId)
    url.searchParams.set("response_type", "code")
    url.searchParams.set("override_default_response_type", "true")
    url.searchParams.set("state", state)
    return url
  }
  const url = new URL("https://www.instagram.com/oauth/authorize")
  url.searchParams.set("client_id", app.appId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("scope", IG_SCOPES.join(","))
  url.searchParams.set("state", state)
  return url
}

export type Grant = { token: string; expiresIn: number; scopes: string[]; accounts: IgAccountInfo[] }

export class LoginError extends Error {
  constructor(readonly reason: "exchange" | "noaccounts") {
    super(reason)
  }
}

/** Turns the code Meta sends back into a token and the accounts it can act for. */
export async function exchangeCode(
  app: IgAppConfig,
  code: string,
  redirectUri: string,
  apiVersion: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Grant> {
  if (app.mode === "unified") {
    const url = new URL(`https://graph.facebook.com/${apiVersion}/oauth/access_token`)
    url.searchParams.set("client_id", app.appId)
    url.searchParams.set("client_secret", app.appSecret)
    url.searchParams.set("redirect_uri", redirectUri)
    url.searchParams.set("code", code)
    const r = (await (await fetchImpl(url, { signal: AbortSignal.timeout(20_000) })).json()) as { access_token?: string; expires_in?: number }
    if (!r.access_token) throw new LoginError("exchange")
    const accounts = await facebookAccounts(apiVersion, r.access_token, fetchImpl)
    if (accounts.length === 0) throw new LoginError("noaccounts")
    // without expires_in, or 0, the system-user token does not expire
    const expiresIn = typeof r.expires_in === "number" && r.expires_in > 0 ? r.expires_in : NEVER_EXPIRES_SEC
    return { token: r.access_token, expiresIn, scopes: UNIFIED_SCOPES, accounts }
  }

  const form = new URLSearchParams({
    client_id: app.appId,
    client_secret: app.appSecret,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
    code,
  })
  const short = (await (await fetchImpl("https://api.instagram.com/oauth/access_token", { method: "POST", body: form })).json()) as {
    access_token?: string
  }
  if (!short.access_token) throw new LoginError("exchange")
  const longUrl = new URL("https://graph.instagram.com/access_token")
  longUrl.searchParams.set("grant_type", "ig_exchange_token")
  longUrl.searchParams.set("client_secret", app.appSecret)
  longUrl.searchParams.set("access_token", short.access_token)
  const long = (await (await fetchImpl(longUrl)).json()) as { access_token?: string; expires_in?: number }
  if (!long.access_token) throw new LoginError("exchange")
  const me = await httpInstagram(apiVersion, fetchImpl).getMe(long.access_token)
  return { token: long.access_token, expiresIn: long.expires_in ?? 60 * 86400, scopes: IG_SCOPES, accounts: [me] }
}

/**
 * Stores each account of the grant for this user and subscribes it to webhooks. With Unified
 * Login a failed subscription does not stop the connection: the account shows «No active
 * notifications» and Reactivate webhooks tries again.
 */
export async function saveGrant(
  db: Db,
  userId: string,
  grant: Grant,
  encKey: string,
  apiVersion: string,
  fetchImpl: typeof fetch = fetch,
  log: (msg: string, data?: unknown) => void = () => {},
) {
  const ig = httpInstagram(apiVersion, fetchImpl)
  const unified = grant.scopes.includes("instagram_basic")
  for (const a of grant.accounts) {
    // with Unified Login, the Page token when there is one: it is the token Meta documents for messaging
    const token = a.token ?? grant.token
    await db.query(
      `insert into ig_accounts (user_id, ig_user_id, username, profile_pic_url, access_token_enc, token_expires_at, scopes, status)
       values ($1, $2, $3, $4, $5, now() + make_interval(secs => $6), $7, 'ok')
       on conflict (ig_user_id) do update set
         username = excluded.username, profile_pic_url = excluded.profile_pic_url,
         access_token_enc = excluded.access_token_enc, token_expires_at = excluded.token_expires_at,
         scopes = excluded.scopes, status = 'ok'
       where ig_accounts.user_id = excluded.user_id`,
      [userId, a.user_id, a.username, a.profile_picture_url ?? null, encrypt(token, encKey), grant.expiresIn, grant.scopes],
    )
    try {
      await ig.subscribe(token, a.user_id, WEBHOOK_FIELDS)
      await db.query(`update ig_accounts set webhooks_subscribed = true where ig_user_id = $1 and user_id = $2`, [a.user_id, userId])
    } catch (e) {
      if (!unified) throw e
      log("[connect] could not subscribe to webhooks", { account: a.username, error: String(e) })
      await db.query(`update ig_accounts set webhooks_subscribed = false where ig_user_id = $1 and user_id = $2`, [a.user_id, userId])
    }
  }
}
