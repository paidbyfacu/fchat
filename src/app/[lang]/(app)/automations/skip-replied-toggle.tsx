"use client"

import { useState, useTransition } from "react"
import { toast } from "sonner"
import { Switch } from "@/components/ui/switch"
import { useT } from "@/components/i18n"
import { setSkipReplied } from "../actions"

export function SkipRepliedToggle({ id, on }: { id: string; on: boolean }) {
  const [checked, setChecked] = useState(on)
  const [pending, start] = useTransition()
  const t = useT().t.automations
  return (
    <div className="flex items-start justify-between gap-4 rounded-md bg-card p-4 shadow-card">
      <div className="grid gap-1">
        <span id="skip-replied-label" className="font-medium">
          {t.skipReplied}
        </span>
        <span className="text-sm text-muted-foreground">{t.skipRepliedHint}</span>
      </div>
      <Switch
        aria-labelledby="skip-replied-label"
        checked={checked}
        disabled={pending}
        onCheckedChange={(next) =>
          start(async () => {
            setChecked(next)
            try {
              await setSkipReplied(id, next)
              toast.success(next ? t.skipRepliedOn : t.skipRepliedOff)
            } catch {
              setChecked(!next)
              toast.error(t.skipRepliedError)
            }
          })
        }
      />
    </div>
  )
}
