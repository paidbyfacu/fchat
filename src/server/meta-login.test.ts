import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { openDb, type Db } from "./db"
import { decrypt } from "./crypto"
import { facebookAccounts, graphHost, httpInstagram, isFacebookToken, NEVER_EXPIRES_SEC } from "./instagram"
import { authorizeUrl, exchangeCode, LoginError, saveGrant, type Grant } from "./meta-login"
import { igApp, saveIgApp, webhookSecrets, type IgAppConfig } from "./config"

const V = "v23.0"
const KEY = Buffer.alloc(32, 7).toString("base64")
const FB = "EAAtestfacebooktoken"
const IG = "IGAAtestinstagramtoken"

type Call = { url: URL; method: string }

/** Fake Meta: each route answers by host and path; anything else is a 404 with a Graph error. */
function fakeMeta(routes: Record<string, (u: URL) => unknown | Response>) {
  const calls: Call[] = []
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url)
    calls.push({ url, method: init?.method ?? "GET" })
    const key = `${init?.method ?? "GET"} ${url.host}${url.pathname}`
    const route = routes[key]
    if (!route) return Response.json({ error: { message: `no route ${key}`, code: 100 } }, { status: 404 })
    const out = route(url)
    return out instanceof Response ? out : Response.json(out)
  }) as typeof fetch
  return { impl, calls }
}

const unifiedApp: IgAppConfig = { appId: "1234567890", appSecret: "s".repeat(32), source: "panel", mode: "unified", configId: "9876543210" }
const igLoginApp: IgAppConfig = { appId: "1111111111", appSecret: "i".repeat(32), source: "panel", mode: "instagram" }

describe("Graph host per token", () => {
  it("Facebook tokens go to graph.facebook.com, Instagram ones to graph.instagram.com", () => {
    expect(isFacebookToken(FB)).toBe(true)
    expect(isFacebookToken(IG)).toBe(false)
    expect(graphHost(FB)).toBe("https://graph.facebook.com")
    expect(graphHost(IG)).toBe("https://graph.instagram.com")
  })

  it("the client sends every call to the token's host", async () => {
    const meta = fakeMeta({
      [`POST graph.facebook.com/${V}/me/messages`]: () => ({ message_id: "m1" }),
      [`POST graph.instagram.com/${V}/me/messages`]: () => ({ message_id: "m2" }),
    })
    const ig = httpInstagram(V, meta.impl)
    await ig.sendMessage(FB, "me", { id: "u1" }, { text: "hola" })
    await ig.sendMessage(IG, "me", { id: "u1" }, { text: "hola" })
    expect(meta.calls.map((c) => c.url.host)).toEqual(["graph.facebook.com", "graph.instagram.com"])
  })

  it("with a Page token, webhooks fall back to the Page subscription; Instagram tokens do not", async () => {
    const meta = fakeMeta({
      [`GET graph.facebook.com/${V}/me`]: () => ({ id: "p1", instagram_business_account: { id: "17841" } }),
      [`POST graph.facebook.com/${V}/p1/subscribed_apps`]: (u) => {
        expect(u.searchParams.get("subscribed_fields")).toBe("feed")
        return { success: true }
      },
    })
    const ig = httpInstagram(V, meta.impl)
    await ig.subscribe("EAApage1", "17841", ["comments"])
    await expect(ig.subscribe("EAApage1", "99999", ["comments"])).rejects.toThrow(/no route/)
    await expect(ig.subscribe(IG, "17841", ["comments"])).rejects.toThrow(/no route/)
  })

  it("a Facebook token is never renewed", async () => {
    const meta = fakeMeta({})
    await expect(httpInstagram(V, meta.impl).refreshToken(FB)).rejects.toThrow(/not renewed/)
    expect(meta.calls).toHaveLength(0)
  })
})

describe("Instagram accounts of a Facebook token", () => {
  it("reads the assigned accounts with their picture", async () => {
    const meta = fakeMeta({
      [`GET graph.facebook.com/${V}/me/assigned_instagram_accounts`]: () => ({
        data: [{ id: "17841", username: "marca" }, { id: "17842" }],
      }),
      [`GET graph.facebook.com/${V}/17841`]: () => ({ username: "marca", profile_picture_url: "https://x/p.jpg" }),
      [`GET graph.facebook.com/${V}/17842`]: () => ({ username: "otra" }),
    })
    expect(await facebookAccounts(V, FB, meta.impl)).toEqual([
      { user_id: "17841", username: "marca", profile_picture_url: "https://x/p.jpg" },
      { user_id: "17842", username: "otra" },
    ])
  })

  it("with a Page token it falls back to the Page's Instagram account", async () => {
    const meta = fakeMeta({
      [`GET graph.facebook.com/${V}/me`]: () => ({ instagram_business_account: { id: "17843", username: "pagina" } }),
    })
    expect(await facebookAccounts(V, FB, meta.impl)).toEqual([{ user_id: "17843", username: "pagina" }])
  })

  it("each account carries the token of its linked Page, and Page-only accounts count too", async () => {
    const meta = fakeMeta({
      [`GET graph.facebook.com/${V}/me/accounts`]: () => ({
        data: [
          { id: "p1", access_token: "EAApage1", instagram_business_account: { id: "17841", username: "marca" } },
          { id: "p2", access_token: "EAApage2", instagram_business_account: { id: "17844", username: "solopagina" } },
          { id: "p3", access_token: "EAApage3" },
        ],
      }),
      [`GET graph.facebook.com/${V}/me/assigned_instagram_accounts`]: () => ({ data: [{ id: "17841", username: "marca" }] }),
    })
    expect(await facebookAccounts(V, FB, meta.impl)).toEqual([
      { user_id: "17841", username: "marca", token: "EAApage1" },
      { user_id: "17844", username: "solopagina", token: "EAApage2" },
    ])
  })

  it("getMe of a Facebook token is its first account, and fails without one", async () => {
    const one = fakeMeta({
      [`GET graph.facebook.com/${V}/me/assigned_instagram_accounts`]: () => ({ data: [{ id: "17841", username: "marca" }] }),
    })
    expect(await httpInstagram(V, one.impl).getMe(FB)).toMatchObject({ user_id: "17841", username: "marca" })
    const none = fakeMeta({ [`GET graph.facebook.com/${V}/me/assigned_instagram_accounts`]: () => ({ data: [] }) })
    await expect(httpInstagram(V, none.impl).getMe(FB)).rejects.toThrow(/no Instagram account/)
  })
})

describe("login URL", () => {
  it("Unified Login opens the Facebook dialog with the configuration and no scope", () => {
    const u = authorizeUrl(unifiedApp, "https://fchat.test/api/instagram/callback", "st", V)
    expect(u.origin + u.pathname).toBe(`https://www.facebook.com/${V}/dialog/oauth`)
    expect(u.searchParams.get("config_id")).toBe("9876543210")
    expect(u.searchParams.get("client_id")).toBe("1234567890")
    expect(u.searchParams.get("response_type")).toBe("code")
    expect(u.searchParams.get("override_default_response_type")).toBe("true")
    expect(u.searchParams.get("state")).toBe("st")
    expect(u.searchParams.has("scope")).toBe(false)
  })

  it("Instagram Login keeps the Instagram authorize URL with its scopes", () => {
    const u = authorizeUrl(igLoginApp, "https://fchat.test/api/instagram/callback", "st", V)
    expect(u.origin + u.pathname).toBe("https://www.instagram.com/oauth/authorize")
    expect(u.searchParams.get("scope")).toBe("instagram_business_basic,instagram_business_manage_messages,instagram_business_manage_comments")
    expect(u.searchParams.has("config_id")).toBe(false)
  })
})

describe("code exchange", () => {
  const assigned = { [`GET graph.facebook.com/${V}/me/assigned_instagram_accounts`]: () => ({ data: [{ id: "17841", username: "marca" }] }) }

  it("Unified Login: code → system-user token that never expires → its accounts", async () => {
    const meta = fakeMeta({
      [`GET graph.facebook.com/${V}/oauth/access_token`]: (u) => {
        expect(u.searchParams.get("code")).toBe("CODE")
        expect(u.searchParams.get("client_secret")).toBe(unifiedApp.appSecret)
        return { access_token: FB, token_type: "bearer" }
      },
      ...assigned,
    })
    const g = await exchangeCode(unifiedApp, "CODE", "https://fchat.test/cb", V, meta.impl)
    expect(g.token).toBe(FB)
    expect(g.expiresIn).toBe(NEVER_EXPIRES_SEC)
    expect(g.accounts).toEqual([{ user_id: "17841", username: "marca" }])
    expect(g.scopes).toContain("instagram_basic")
  })

  it("Unified Login keeps the lifetime Meta reports when there is one", async () => {
    const meta = fakeMeta({
      [`GET graph.facebook.com/${V}/oauth/access_token`]: () => ({ access_token: FB, expires_in: 5_000_000 }),
      ...assigned,
    })
    expect((await exchangeCode(unifiedApp, "CODE", "https://fchat.test/cb", V, meta.impl)).expiresIn).toBe(5_000_000)
  })

  it("Unified Login without any Instagram account ticked is a noaccounts error", async () => {
    const meta = fakeMeta({
      [`GET graph.facebook.com/${V}/oauth/access_token`]: () => ({ access_token: FB }),
      [`GET graph.facebook.com/${V}/me/assigned_instagram_accounts`]: () => ({ data: [] }),
    })
    const err = await exchangeCode(unifiedApp, "CODE", "https://fchat.test/cb", V, meta.impl).catch((e) => e)
    expect(err).toBeInstanceOf(LoginError)
    expect(err.reason).toBe("noaccounts")
  })

  it("a rejected code is an exchange error", async () => {
    const meta = fakeMeta({
      [`GET graph.facebook.com/${V}/oauth/access_token`]: () => Response.json({ error: { message: "bad code" } }, { status: 400 }),
    })
    const err = await exchangeCode(unifiedApp, "CODE", "https://fchat.test/cb", V, meta.impl).catch((e) => e)
    expect(err).toBeInstanceOf(LoginError)
    expect(err.reason).toBe("exchange")
  })

  it("Instagram Login still goes short token → 60-day token → graph.instagram.com", async () => {
    const meta = fakeMeta({
      ["POST api.instagram.com/oauth/access_token"]: () => ({ access_token: "IGshort" }),
      ["GET graph.instagram.com/access_token"]: () => ({ access_token: IG, expires_in: 5_184_000 }),
      [`GET graph.instagram.com/${V}/me`]: () => ({ user_id: "17841", username: "marca" }),
    })
    const g = await exchangeCode(igLoginApp, "CODE", "https://fchat.test/cb", V, meta.impl)
    expect(g).toMatchObject({ token: IG, expiresIn: 5_184_000, accounts: [{ user_id: "17841", username: "marca" }] })
    expect(meta.calls.some((c) => c.url.host === "graph.facebook.com")).toBe(false)
  })
})

describe("saving the connection", () => {
  let db: Db
  let userId: string
  beforeEach(async () => {
    db = await openDb({ pgliteDir: "memory://", url: "" })
    ;[{ id: userId }] = await db.query<{ id: string }>(`insert into users (email, password_hash) values ('a@b.c', 'x') returning id`)
  })

  const grant = (scopes: string[], token = FB): Grant => ({
    token,
    expiresIn: NEVER_EXPIRES_SEC,
    scopes,
    accounts: [
      { user_id: "17841", username: "marca" },
      { user_id: "17842", username: "otra" },
    ],
  })

  it("Unified Login stores every account and subscribes each one to webhooks", async () => {
    const meta = fakeMeta({
      [`POST graph.facebook.com/${V}/17841/subscribed_apps`]: () => ({ success: true }),
      [`POST graph.facebook.com/${V}/17842/subscribed_apps`]: () => ({ success: true }),
    })
    await saveGrant(db, userId, grant(["instagram_basic"]), KEY, V, meta.impl)
    const rows = await db.query<{ username: string; webhooks_subscribed: boolean; access_token_enc: Uint8Array; years: number }>(
      `select username, webhooks_subscribed, access_token_enc, extract(year from token_expires_at) - extract(year from now()) years
       from ig_accounts order by username`,
    )
    expect(rows.map((r) => [r.username, r.webhooks_subscribed])).toEqual([
      ["marca", true],
      ["otra", true],
    ])
    expect(decrypt(rows[0].access_token_enc, KEY)).toBe(FB)
    expect(Number(rows[0].years)).toBeGreaterThanOrEqual(9)
  })

  it("Unified Login stores and uses the Page token of an account that has one", async () => {
    const meta = fakeMeta({
      [`POST graph.facebook.com/${V}/17841/subscribed_apps`]: () => ({ success: true }),
    })
    const g: Grant = { ...grant(["instagram_basic"]), accounts: [{ user_id: "17841", username: "marca", token: "EAApage1" }] }
    await saveGrant(db, userId, g, KEY, V, meta.impl)
    const [row] = await db.query<{ access_token_enc: Uint8Array }>(`select access_token_enc from ig_accounts`)
    expect(decrypt(row.access_token_enc, KEY)).toBe("EAApage1")
  })

  it("Unified Login: a failed webhook subscription does not stop the connection", async () => {
    const meta = fakeMeta({})
    const logs: string[] = []
    await saveGrant(db, userId, grant(["instagram_basic"]), KEY, V, meta.impl, (m) => logs.push(m))
    const rows = await db.query<{ status: string; webhooks_subscribed: boolean }>(`select status, webhooks_subscribed from ig_accounts`)
    expect(rows).toEqual([
      { status: "ok", webhooks_subscribed: false },
      { status: "ok", webhooks_subscribed: false },
    ])
    expect(logs).toHaveLength(2)
  })

  it("Instagram Login: a failed subscription still fails the connection, as before", async () => {
    const meta = fakeMeta({})
    await expect(saveGrant(db, userId, grant(["instagram_business_basic"], IG), KEY, V, meta.impl)).rejects.toThrow()
  })
})

describe("app config", () => {
  const saved = { ...process.env }
  beforeEach(() => {
    const g = globalThis as unknown as { __db?: Promise<Db>; __cfg?: Map<string, Promise<string>> }
    g.__db = openDb({ pgliteDir: "memory://", url: "" })
    g.__cfg?.clear()
    process.env.TOKEN_ENC_KEY = KEY
    for (const k of ["META_APP_ID", "META_APP_SECRET", "META_CONFIG_ID", "IG_APP_ID", "IG_APP_SECRET"]) delete process.env[k]
  })
  afterEach(() => {
    process.env = { ...saved }
    ;(globalThis as unknown as { __db?: unknown }).__db = undefined
  })

  it("an app pasted with a configuration ID is Unified Login; without one, Instagram Login", async () => {
    expect(await igApp()).toBeNull()
    await saveIgApp("1234567890", "a".repeat(32), "9876543210")
    expect(await igApp()).toMatchObject({ mode: "unified", configId: "9876543210", source: "panel", appSecret: "a".repeat(32) })
    await saveIgApp("1234567890", "b".repeat(32))
    const app = await igApp()
    expect(app).toMatchObject({ mode: "instagram", source: "panel" })
    expect(app?.configId).toBeUndefined()
  })

  it("environment variables win, META_* before IG_*", async () => {
    await saveIgApp("1234567890", "a".repeat(32))
    process.env.IG_APP_ID = "2222222222"
    process.env.IG_APP_SECRET = "c".repeat(32)
    expect(await igApp()).toMatchObject({ mode: "instagram", source: "env", appId: "2222222222" })
    process.env.META_APP_ID = "3333333333"
    process.env.META_APP_SECRET = "d".repeat(32)
    // without META_CONFIG_ID, Unified Login is not complete and IG_* still applies
    expect(await igApp()).toMatchObject({ mode: "instagram", appId: "2222222222" })
    process.env.META_CONFIG_ID = "4444444444"
    expect(await igApp()).toMatchObject({ mode: "unified", source: "env", appId: "3333333333", configId: "4444444444" })
  })

  it("the webhook accepts the signature of any secret the installation knows", async () => {
    await saveIgApp("1234567890", "a".repeat(32))
    process.env.META_APP_ID = "3333333333"
    process.env.META_APP_SECRET = "d".repeat(32)
    process.env.META_CONFIG_ID = "4444444444"
    process.env.IG_APP_ID = "2222222222"
    process.env.IG_APP_SECRET = "a".repeat(32)
    expect(await webhookSecrets()).toEqual(["d".repeat(32), "a".repeat(32)])
  })
})
