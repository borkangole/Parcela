// How calendar items look: a small marker whose shape says what it is (so it never relies on
// colour alone), and a list of items for a day or an agenda.
import Link from "next/link";
import type { CalendarItem, Layer } from "@/lib/calendar";
import { formatTimeRange } from "@/lib/calendar";
import { formatDay } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function Marker({ layer, late, done, className }: { layer: Layer; late?: boolean; done?: boolean; className?: string }) {
  const tone = late ? "cherry" : done ? "silver" : "ink";
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0",
        layer === "EVENT" && (tone === "cherry" ? "rounded-[2px] bg-cherry" : tone === "silver" ? "rounded-[2px] bg-silver" : "rounded-[2px] bg-ink"),
        layer === "PAYMENT_DUE" && (late ? "rounded-full bg-cherry" : "rounded-full bg-grey"),
        layer === "RESERVATION_ENDS" && (late ? "rounded-[2px] border-[1.5px] border-cherry" : "rounded-[2px] border-[1.5px] border-ink"),
        layer === "FOLLOW_UP" && (late ? "rounded-full border-[1.5px] border-cherry" : "rounded-full border-[1.5px] border-grey"),
        layer === "COMMISSION" && (done ? "rotate-45 rounded-[1px] bg-silver" : "rotate-45 rounded-[1px] bg-grey"),
        className,
      )}
    />
  );
}

export function ItemList({
  items,
  onOpenEvent,
  showTime = true,
  showDay = false,
}: {
  items: CalendarItem[];
  onOpenEvent?: (item: CalendarItem) => void;
  showTime?: boolean;
  /** Add the date to each line (for lists that mix days, like "Overdue"). */
  showDay?: boolean;
}) {
  return (
    <ul className="divide-y divide-border/60">
      {items.map((it) => {
        const body = (
          <>
            <Marker layer={it.layer} late={it.late} done={it.done} className="mt-[0.4rem]" />
            <span className="min-w-0 flex-1">
              <span
                className={cn(
                  "block text-[0.875rem]",
                  it.done ? "text-grey" : "text-ink",
                  it.event?.cancelled && "line-through",
                  it.late && "text-cherry",
                )}
              >
                {it.title}
              </span>
              <span className="mt-0.5 block text-[0.75rem] text-grey">
                {[
                  showDay ? formatDay(it.day) : null,
                  showTime && it.layer === "EVENT" ? formatTimeRange(it.time, it.event?.endTime ?? null) : null,
                  it.detail,
                  it.late && !showDay ? "Overdue" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
          </>
        );
        const row = "flex w-full items-start gap-3 py-3 text-left";
        return (
          <li key={it.id}>
            {it.event && onOpenEvent ? (
              <button type="button" onClick={() => onOpenEvent(it)} className={cn(row, "rounded-sm hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none")}>
                {body}
              </button>
            ) : it.href ? (
              <Link href={it.href} className={cn(row, "rounded-sm hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none")}>
                {body}
              </Link>
            ) : (
              <div className={row}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
