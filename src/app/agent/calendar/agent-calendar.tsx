"use client";

// The agent's agenda: what's overdue, today, and the days ahead, with a button to add a site visit.
import { Plus } from "lucide-react";
import { useState } from "react";
import type { EventResult } from "@/actions/calendar";
import { type Choice, EventSheet, type InquiryChoice } from "@/components/calendar/event-sheet";
import { ItemList } from "@/components/calendar/items";
import { Button } from "@/components/ui/button";
import type { CalendarItem, EventData } from "@/lib/calendar";
import { formatDay } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function AgentCalendar({
  items,
  today,
  userId,
  inquiries,
  lots,
}: {
  items: CalendarItem[];
  today: string;
  userId: string;
  inquiries: InquiryChoice[];
  lots: Choice[];
}) {
  const [sheet, setSheet] = useState<{ event: EventData | null } | null>(null);
  const [result, setResult] = useState<EventResult | null>(null);

  const overdue = items.filter((i) => i.day < today && i.late);
  const ahead = items.filter((i) => i.day >= today);
  const days = [...new Set(ahead.map((i) => i.day))];
  const todayCount = ahead.filter((i) => i.day === today).length;

  const open = (it: CalendarItem) => setSheet({ event: it.event! });

  return (
    <div className="space-y-6">
      <div>
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">My calendar</p>
        <h1 className="mt-2 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          {todayCount === 0 ? "Nothing today" : `${todayCount} ${todayCount === 1 ? "thing" : "things"} today`}
        </h1>
        <p className="mt-1 text-[0.875rem] text-grey">
          {overdue.length ? `${overdue.length} overdue · ` : ""}the next 30 days
        </p>
      </div>

      <Button className="h-12 w-full text-[0.9375rem]" onClick={() => setSheet({ event: null })}>
        <Plus />
        Add a site visit
      </Button>

      {result ? (
        <p role="status" className={cn("text-[0.8125rem]", result.ok ? "text-ink" : "text-cherry")}>
          {result.ok ? result.message : result.error}
        </p>
      ) : null}

      {overdue.length ? (
        <section aria-labelledby="cal-overdue" className="rounded-lg border border-cherry/40 bg-card px-4">
          <h2 id="cal-overdue" className="border-b border-border/60 py-2.5 text-[0.8125rem] font-semibold text-cherry">
            Overdue
          </h2>
          <ItemList items={overdue} onOpenEvent={open} showDay />
        </section>
      ) : null}

      {days.length === 0 ? (
        <p className="rounded-lg border border-border/80 bg-card px-4 py-10 text-center text-[0.875rem] text-grey">
          Nothing in the next 30 days. Add a site visit, or set follow-up dates on your inquiries.
        </p>
      ) : (
        days.map((d) => (
          <section key={d} className="rounded-lg border border-border/80 bg-card px-4">
            <h2 className={cn("border-b border-border/60 py-2.5 text-[0.8125rem] font-semibold", d === today ? "text-ink" : "text-grey")}>
              {d === today ? "Today · " : ""}
              {formatDay(d)}
            </h2>
            <ItemList items={ahead.filter((i) => i.day === d)} onOpenEvent={open} />
          </section>
        ))
      )}

      <EventSheet
        open={sheet !== null}
        event={sheet?.event ?? null}
        day={today}
        inquiries={inquiries}
        lots={lots}
        canEdit={!sheet?.event || sheet.event.createdById === userId}
        side="bottom"
        onClose={() => setSheet(null)}
        onSaved={(r) => {
          setResult(r);
          setSheet(null);
        }}
      />
    </div>
  );
}
