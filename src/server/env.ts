// Configuration from environment variables. All of them are optional: missing
// secrets are generated automatically and the Instagram app is set up from the
// dashboard, see config.ts.

const isProd = process.env.NODE_ENV === "production"

function positiveInt(v: string | undefined, fallback: number): number {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

function nonNegative(v: string | undefined, fallback: number): number {
  if (v === undefined || v.trim() === "") return fallback
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export const env = {
  isProd,
  /** Public URL of the dashboard. On Vercel, if not set, it comes from the production domain. */
  publicUrl: () => {
    const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
    const url = process.env.PUBLIC_URL || (vercel ? `https://${vercel}` : "http://localhost:3000")
    return url.replace(/\/$/, "")
  },
  apiVersion: () => process.env.IG_API_VERSION ?? "v26.0",
  ownerEmail: () => process.env.OWNER_EMAIL,
  ownerPassword: () => process.env.OWNER_PASSWORD,
  /** Secret for /api/cron. Vercel sends it automatically if the variable is named CRON_SECRET. */
  cronSecret: () => process.env.CRON_SECRET,
  /**
   * Own cap of private replies per account, 200 per hour: Meta documents 750 but throttled a
   * real account at about 130 per hour. While there is room they go out right away; past it
   * they line up and go out spread evenly over the hour, in comment order.
   */
  privateReplyCaps: () => ({
    perMinute: positiveInt(process.env.IG_PRIVATE_REPLIES_PER_MINUTE, 40),
    perHour: positiveInt(process.env.IG_PRIVATE_REPLIES_PER_HOUR, 200),
  }),
  /**
   * Random gap between private replies, in seconds: each one goes out between min and max
   * seconds after the previous one, so they never come in bursts. 0 and 0 turns it off.
   */
  privateReplyGap: () => {
    const min = nonNegative(process.env.IG_PRIVATE_REPLY_GAP_MIN_SEC, 1)
    const max = nonNegative(process.env.IG_PRIVATE_REPLY_GAP_MAX_SEC, 8)
    return { min: Math.min(min, max), max: Math.max(min, max) }
  },
  /** Instagram token pasted by hand, without OAuth. */
  igAccessToken: () => process.env.IG_ACCESS_TOKEN?.trim() || undefined,
}
