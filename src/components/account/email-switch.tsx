"use client";

// Turns Parcela's emails to you on or off. Used on the Account tab (agents) and Settings (admins).
import { useState, useTransition } from "react";
import { type SettingsResult, setMyEmails } from "@/actions/settings";
import { cn } from "@/lib/utils";

export function EmailSwitch({ on: saved, what }: { on: boolean; what: string }) {
  const [on, setOn] = useState(saved);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SettingsResult | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-4">
        <p className="text-[0.8125rem] text-grey">{what}</p>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Email me"
          disabled={pending}
          onClick={() => {
            const next = !on;
            setOn(next);
            setResult(null);
            start(async () => {
              const r = await setMyEmails(next);
              setResult(r);
              if (!r.ok) setOn(!next);
            });
          }}
          className={cn(
            "relative h-6 w-11 shrink-0 rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
            on ? "bg-ink" : "bg-muted-foreground/30",
          )}
        >
          <span className={cn("absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-xs transition-transform", on && "translate-x-5")} />
        </button>
      </div>
      {result ? (
        <p role="status" className={cn("text-[0.75rem]", result.ok ? "text-grey" : "text-cherry")}>
          {result.ok ? result.message : result.error}
        </p>
      ) : null}
    </div>
  );
}
