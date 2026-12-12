"use server"

import { refresh } from "next/cache"
import { igApp, saveIgApp } from "@/server/config"
import { getActionT } from "@/server/i18n"
import { requireUser } from "@/server/session"

export type IgAppState = { ok?: boolean; error?: string; field?: "appId" | "appSecret" | "configId" }

/**
 * Saves the app each person creates in Meta. With Unified Login it is the Meta app ID and
 * secret plus the configuration ID; with Instagram Login, the Instagram app ID and secret.
 */
export async function saveIgAppAction(_prev: IgAppState, form: FormData): Promise<IgAppState> {
  await requireUser()
  const t = (await getActionT()).t.conectar
  const unified = form.get("mode") !== "instagram"
  const appId = String(form.get("appId") ?? "").replace(/\s/g, "").slice(0, 40)
  const appSecret = String(form.get("appSecret") ?? "").replace(/\s/g, "").slice(0, 80)
  const configId = String(form.get("configId") ?? "").replace(/\s/g, "").slice(0, 40)
  const current = await igApp().catch(() => null)
  if (current?.source === "env") {
    return { error: t.errEnv }
  }
  if (!/^\d{8,25}$/.test(appId)) {
    return { error: unified ? t.errAppIdMeta : t.errAppId, field: "appId" }
  }
  if (!/^[A-Za-z0-9]{20,64}$/.test(appSecret)) {
    return { error: t.errAppSecret, field: "appSecret" }
  }
  if (unified && !/^\d{8,25}$/.test(configId)) {
    return { error: t.errConfigId, field: "configId" }
  }
  await saveIgApp(appId, appSecret, unified ? configId : undefined)
  refresh()
  return { ok: true }
}
