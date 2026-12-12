"use server"

import { refresh } from "next/cache"
import { getDb } from "@/server/db"
import { prioritizeMedia, removeFromQueue } from "@/server/queue"
import { requireUser } from "@/server/session"

/** Takes people out of the queue so FChat never sends them that message. Returns how many. */
export async function removeFromQueueAction(runIds: string[]): Promise<number> {
  const user = await requireUser()
  if (!Array.isArray(runIds)) return 0
  const n = await removeFromQueue(await getDb(), user.id, runIds.slice(0, 1000).map(String))
  refresh()
  return n
}

/** Sends everyone waiting for this post first, once. Returns how many were moved ahead. */
export async function prioritizeMediaAction(mediaId: string): Promise<number> {
  const user = await requireUser()
  const n = await prioritizeMedia(await getDb(), user.id, String(mediaId))
  refresh()
  return n
}
