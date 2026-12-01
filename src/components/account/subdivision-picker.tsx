"use client";

// Which subdivisions you see: all of them, or just one. Lots, the maps, the dashboard,
// contracts, payments, commissions, the calendar and reports follow it. Only for you.
// Used on the Settings page (admins) and the Account tab (agents).
import { Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type SettingsResult, setShownSubdivisions } from "@/actions/settings";
import { cn } from "@/lib/utils";

export type SubdivisionOption = { slug: string; name: string; lots: number; location: string | null };

const ALL = "ALL";

export function SubdivisionPicker({
  options,
  picked,
  compact = false,
}: {
  options: SubdivisionOption[];
  /** What's saved: the slugs shown, or empty for all of them. */
  picked: string[];
  /** One column, for phones. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SettingsResult | null>(null);
  const saved = picked.length === 1 && options.some((o) => o.slug === picked[0]) ? picked[0] : ALL;
  const [value, setValue] = useState(saved);
  const total = options.reduce((n, o) => n + o.lots, 0);

  const choices = [
    {
      id: ALL,
      title: options.length === 2 ? "Both" : "All subdivisions",
      detail: `${total} lots in ${options.length} subdivisions`,
    },
    ...options.map((o) => ({ id: o.slug, title: `${o.name} only`, detail: `${o.lots} lots${o.location ? ` · ${o.location}` : ""}` })),
  ];

  function pick(id: string) {
    if (id === value || pending) return;
    const was = value;
    setValue(id);
    setResult(null);
    start(async () => {
      const r = await setShownSubdivisions(id === ALL ? [] : [id]);
      setResult(r);
      if (r.ok) router.refresh();
      else setValue(was);
    });
  }

  return (
    <div>
      <div
        role="radiogroup"
        aria-label="Subdivisions to show"
        className={cn("grid gap-2", compact ? "grid-cols-1" : "sm:grid-cols-3")}
      >
        {choices.map((c) => {
          const on = c.id === value;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={pending}
              onClick={() => pick(c.id)}
              className={cn(
                "flex items-start gap-3 rounded-md border px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait",
                on ? "border-ink bg-muted/40" : "border-border/80 hover:border-silver hover:bg-muted/30",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                  on ? "border-ink bg-ink text-white" : "border-silver",
                )}
              >
                {on ? <Check className="size-3" strokeWidth={3} /> : null}
              </span>
              <span className="min-w-0">
                <span className="block text-[0.875rem] font-medium text-ink">{c.title}</span>
                <span className="block truncate text-[0.75rem] text-grey">{c.detail}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-3 min-h-5 text-[0.8125rem]" aria-live="polite">
        {pending ? (
          <span className="text-grey">Saving…</span>
        ) : result ? (
          <span className={result.ok ? "text-grey" : "text-cherry"}>{result.ok ? result.message : result.error}</span>
        ) : (
          <span className="text-grey">Only for you. Everyone else keeps their own choice.</span>
        )}
      </p>
    </div>
  );
}
