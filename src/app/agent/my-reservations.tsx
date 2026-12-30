"use client";

// On the agent's phone: their buyers' reservations that end soon (or have lapsed), with a
// reminder ready to text. Agents stay the buyer's contact; the office doesn't text buyers.
import { Check, Copy, MessageSquare } from "lucide-react";
import { useState } from "react";
import { formatDay } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import type { EndingReservation } from "@/lib/queries/dashboard";
import { cn } from "@/lib/utils";

function when(daysLeft: number) {
  if (daysLeft < 0) return "Lapsed";
  if (daysLeft === 0) return "Ends today";
  if (daysLeft === 1) return "Ends tomorrow";
  return `Ends in ${daysLeft} days`;
}

function reminder(r: EndingReservation, agentFirstName: string) {
  const first = r.buyer.split(" ")[0];
  const amount = formatPesoExact(r.firstDue / 100);
  const due = r.firstDue > 0 ? ` Your ${r.firstDueName} of ${amount} is due by then.` : "";
  return r.daysLeft < 0
    ? `Hi ${first}, good day! This is ${agentFirstName} of AAA Realty. Your reservation of Lot ${r.lot} at ${r.site} ended on ${formatDay(r.until)}.${r.firstDue > 0 ? ` Your ${r.firstDueName} of ${amount} is still unpaid.` : ""} Please message me so we can keep the lot for you. Thank you!`
    : `Hi ${first}, good day! This is ${agentFirstName} of AAA Realty. A reminder that your reservation of Lot ${r.lot} at ${r.site} holds until ${formatDay(r.until)}.${due} Thank you!`;
}

export function MyReservations({ rows, agentFirstName }: { rows: EndingReservation[]; agentFirstName: string }) {
  const [copied, setCopied] = useState<string | null>(null);
  if (rows.length === 0) return null;

  return (
    <section aria-labelledby="my-reservations" className="rounded-lg border border-border/80 bg-card">
      <h2 id="my-reservations" className="px-4 pt-4 font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
        Remind your clients
      </h2>
      <p className="px-4 pt-1 text-[0.8125rem] text-grey">Reservations ending soon. The buyer&apos;s next payment is due when they end.</p>
      <ul className="mt-2 divide-y divide-border/60 border-t border-border/80">
        {rows.map((r) => {
          const text = reminder(r, agentFirstName);
          return (
            <li key={r.id} className="space-y-2.5 px-4 py-3">
              <div className="flex items-start justify-between gap-3 text-[0.8125rem]">
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">
                    Lot {r.lot} · {r.buyer}
                  </p>
                  <p className="truncate text-[0.75rem] text-grey">
                    {r.site} · until {formatDay(r.until)}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium",
                    r.daysLeft <= 1 ? "bg-cherry text-white" : "bg-muted text-ink",
                  )}
                >
                  {when(r.daysLeft)}
                </span>
              </div>
              <div className="flex gap-2">
                {r.phone ? (
                  <a
                    href={`sms:${r.phone.replace(/\s+/g, "")}?body=${encodeURIComponent(text)}`}
                    className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-ink px-3 text-[0.8125rem] font-medium text-white"
                  >
                    <MessageSquare className="size-3.5" aria-hidden />
                    Text reminder
                  </a>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(text).then(
                      () => setCopied(r.id),
                      () => setCopied(null),
                    );
                  }}
                  className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md border border-border/80 px-3 text-[0.8125rem] font-medium text-ink"
                >
                  {copied === r.id ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
                  {copied === r.id ? "Copied" : "Copy message"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
