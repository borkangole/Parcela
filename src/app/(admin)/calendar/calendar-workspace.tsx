"use client";

// The month grid, filters for what to show, a panel for the day you click, and the event panel.
// On a phone the grid would be too small to read, so it becomes a list of the month's days.
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import type { EventResult } from "@/actions/calendar";
import { type Choice, EventSheet, type InquiryChoice } from "@/components/calendar/event-sheet";
import { ItemList, Marker } from "@/components/calendar/items";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { type CalendarItem, type EventData, LAYERS, type Layer, formatTime, monthLabel, shiftMonth } from "@/lib/calendar";
import { formatDay, formatDayWithYear } from "@/lib/dates";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const PER_CELL = 3;

export function CalendarWorkspace({
  month,
  weeks,
  items,
  today,
  agents,
  inquiries,
  lots,
  canManage,
}: {
  month: string;
  weeks: string[][];
  items: CalendarItem[];
  today: string;
  agents: Choice[];
  inquiries: InquiryChoice[];
  lots: Choice[];
  canManage: boolean;
}) {
  const [shown, setShown] = useState<Set<Layer>>(new Set(LAYERS.map(([l]) => l)));
  // The day opened in the side panel (null = closed).
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ event: EventData | null; day: string } | null>(null);
  const [result, setResult] = useState<EventResult | null>(null);

  const byDay = useMemo(() => {
    const m = new Map<string, CalendarItem[]>();
    for (const it of items) {
      if (!shown.has(it.layer)) continue;
      const list = m.get(it.day) ?? [];
      list.push(it);
      m.set(it.day, list);
    }
    return m;
  }, [items, shown]);

  const counts = useMemo(() => {
    const c = new Map<Layer, number>();
    for (const it of items) if (it.day.startsWith(month)) c.set(it.layer, (c.get(it.layer) ?? 0) + 1);
    return c;
  }, [items, month]);

  function toggle(l: Layer) {
    setShown((s) => {
      const n = new Set(s);
      if (n.has(l)) n.delete(l);
      else n.add(l);
      return n;
    });
  }

  const dayItems = selected ? (byDay.get(selected) ?? []) : [];
  const monthDays = weeks.flat().filter((d) => d.startsWith(month) && byDay.has(d));

  return (
    <div className="space-y-5">
      {/* Month and add */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="size-9" nativeButton={false} render={<Link href={`/calendar?month=${shiftMonth(month, -1)}`} aria-label="Previous month" />}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon" className="size-9" nativeButton={false} render={<Link href={`/calendar?month=${shiftMonth(month, 1)}`} aria-label="Next month" />}>
            <ChevronRight />
          </Button>
          <h2 className="ml-2 text-[1.25rem] font-semibold tracking-[-0.01em] whitespace-nowrap text-ink">{monthLabel(month)}</h2>
          {!today.startsWith(month) ? (
            <Button variant="ghost" className="h-9" nativeButton={false} render={<Link href="/calendar" />}>
              Today
            </Button>
          ) : null}
        </div>
        {canManage ? (
          <Button className="h-9" onClick={() => setSheet({ event: null, day: today.startsWith(month) ? today : `${month}-01` })}>
            <Plus />
            Add event
          </Button>
        ) : null}
      </div>

      {/* What to show */}
      <div role="group" aria-label="Show on the calendar" className="flex flex-wrap items-center gap-1.5">
        {LAYERS.map(([l, label]) => (
          <button
            key={l}
            type="button"
            aria-pressed={shown.has(l)}
            onClick={() => toggle(l)}
            className={cn(
              "flex h-8 items-center gap-2 rounded-md border px-2.5 text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              shown.has(l) ? "border-border/80 bg-card text-ink" : "border-dashed border-border text-grey line-through decoration-grey/50",
            )}
          >
            <Marker layer={l} />
            {label}
            <span className="text-grey tabular-nums">{counts.get(l) ?? 0}</span>
          </button>
        ))}
      </div>

      {result ? (
        <p role="status" className={cn("rounded-md border border-border/80 px-4 py-2.5 text-[0.8125rem]", result.ok ? "bg-muted/50 text-ink" : "text-cherry")}>
          {result.ok ? result.message : result.error}
        </p>
      ) : null}

      <div>
        {/* The month grid (tablet and up) */}
        <section aria-label={monthLabel(month)} className="hidden overflow-hidden rounded-lg border border-border/80 bg-card md:block">
          <div className="grid grid-cols-7 border-b border-border/80">
            {WEEKDAYS.map((w) => (
              <div key={w} className="px-2.5 py-2 font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                {w}
              </div>
            ))}
          </div>
          {weeks.map((week) => (
            <div key={week[0]} className="grid grid-cols-7 border-b border-border/60 last:border-b-0">
              {week.map((d) => {
                const list = byDay.get(d) ?? [];
                const inMonth = d.startsWith(month);
                const isToday = d === today;
                const late = list.some((i) => i.late);
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSelected(d)}
                    aria-haspopup="dialog"
                    aria-label={`${formatDayWithYear(d)}: ${list.length ? `${list.length} ${list.length === 1 ? "item" : "items"}` : "nothing"}${late ? ", something overdue" : ""}`}
                    className={cn(
                      "flex min-h-[7.5rem] min-w-0 flex-col gap-1 border-l border-border/60 p-1.5 text-left transition-colors outline-none first:border-l-0 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                      !inMonth && "bg-muted/30",
                      "hover:bg-muted/40",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-6 items-center justify-center rounded-full text-[0.75rem] tabular-nums",
                        isToday ? "bg-ink font-semibold text-white" : inMonth ? "text-ink" : "text-silver",
                      )}
                    >
                      {Number(d.slice(8))}
                    </span>
                    {list.slice(0, PER_CELL).map((it) => (
                      <span
                        key={it.id}
                        className={cn(
                          "flex min-w-0 items-center gap-1.5 rounded-[4px] px-1 text-[0.6875rem] leading-5",
                          it.layer === "EVENT" && !it.done && "bg-ink/[0.06]",
                          it.late ? "text-cherry" : it.done ? "text-grey" : "text-ink",
                          it.event?.cancelled && "line-through",
                        )}
                      >
                        <Marker layer={it.layer} late={it.late} done={it.done} className="size-1.5" />
                        <span className="truncate">
                          {it.time ? `${formatTime(it.time).replace(" ", "").toLowerCase()} ` : ""}
                          {it.title}
                        </span>
                      </span>
                    ))}
                    {list.length > PER_CELL ? (
                      <span className="px-1 text-[0.6875rem] text-grey">+{list.length - PER_CELL} more</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </section>

        {/* Phone: the month as a list */}
        <section className="space-y-4 md:hidden">
          {monthDays.length === 0 ? (
            <p className="rounded-lg border border-border/80 bg-card px-5 py-10 text-center text-[0.875rem] text-grey">
              Nothing this month.
            </p>
          ) : (
            monthDays.map((d) => (
              <div key={d} className="rounded-lg border border-border/80 bg-card px-4">
                <h3 className={cn("border-b border-border/60 py-2.5 text-[0.8125rem] font-semibold", d === today ? "text-ink" : "text-grey")}>
                  {d === today ? "Today · " : ""}
                  {formatDay(d)}
                </h3>
                <ItemList items={byDay.get(d) ?? []} onOpenEvent={(it) => setSheet({ event: it.event!, day: it.day })} />
              </div>
            ))
          )}
        </section>
      </div>

      <DaySheet
        day={selected}
        today={today}
        items={dayItems}
        canManage={canManage}
        onClose={() => setSelected(null)}
        onAdd={(d) => {
          setSelected(null);
          setSheet({ event: null, day: d });
        }}
        onOpenEvent={(it) => {
          setSelected(null);
          setSheet({ event: it.event!, day: it.day });
        }}
      />

      <EventSheet
        open={sheet !== null}
        event={sheet?.event ?? null}
        day={sheet?.day ?? today}
        agents={agents}
        inquiries={inquiries}
        lots={lots}
        canEdit={canManage}
        onClose={() => setSheet(null)}
        onSaved={(r) => {
          setResult(r);
          setSheet(null);
        }}
      />
    </div>
  );
}

function DaySheet({
  day,
  today,
  items,
  canManage,
  onClose,
  onAdd,
  onOpenEvent,
}: {
  day: string | null;
  today: string;
  items: CalendarItem[];
  canManage: boolean;
  onClose: () => void;
  onAdd: (day: string) => void;
  onOpenEvent: (it: CalendarItem) => void;
}) {
  const heading = useRef<HTMLElement>(null);
  return (
    <Sheet open={day !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        initialFocus={heading}
        overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
        className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[26rem]"
      >
        {day ? (
          <>
            <header ref={heading} tabIndex={-1} className="flex items-start justify-between gap-3 border-b border-border/80 px-6 pt-6 pb-5 outline-none">
              <div>
                <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
                  {day === today ? "Today" : formatDay(day).split(",")[0]}
                </p>
                <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
                  {formatDayWithYear(day)}
                </SheetTitle>
                <SheetDescription className="mt-1 text-[0.8125rem] text-grey">
                  {items.length === 0 ? "Nothing on this day." : `${items.length} ${items.length === 1 ? "item" : "items"}`}
                </SheetDescription>
              </div>
              {canManage ? (
                <Button variant="outline" size="sm" className="mt-6 mr-8" onClick={() => onAdd(day)}>
                  <Plus />
                  Add
                </Button>
              ) : null}
            </header>
            <div className="px-6">{items.length ? <ItemList items={items} onOpenEvent={onOpenEvent} /> : null}</div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
