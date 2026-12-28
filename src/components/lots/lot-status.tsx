// Lot status names and colour swatches. A plain module (not "use client") so both
// server pages and client components can use it.
import type { LotCategory } from "@/data/plan-types";
import { cn } from "@/lib/utils";

export type LotStatus = "AVAILABLE" | "RESERVED" | "SOLD" | "UNAVAILABLE";

export const STATUS_LABEL: Record<LotStatus, string> = {
  AVAILABLE: "Available",
  RESERVED: "Reserved",
  SOLD: "Sold",
  UNAVAILABLE: "On hold",
};

export function StatusSwatch({ status, className }: { status: LotStatus; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2.5 shrink-0 rounded-[2px]",
        status === "AVAILABLE" && "border border-silver bg-white",
        status === "RESERVED" && "bg-ink",
        status === "SOLD" && "bg-cherry",
        status === "UNAVAILABLE" && "lot-hatch border border-silver",
        className,
      )}
    />
  );
}

// Corner and prime lots are outlined in these, over the status colour, on every map. Blue and
// amber, so they never read as a status (red sold, black reserved).
export const CATEGORY_COLOR: Record<LotCategory, string> = { corner: "#2563eb", prime: "#d97706" };
export const CATEGORY_NAME: Record<LotCategory, string> = { corner: "Corner", prime: "Prime" };

/** A corner or prime lot's key: a white square with the kind's coloured outline. */
export function CategorySwatch({ category, className }: { category: LotCategory; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2.5 shrink-0 rounded-[2px] border-2 bg-white", className)}
      style={{ borderColor: CATEGORY_COLOR[category] }}
    />
  );
}

const LEGEND_ORDER: LotStatus[] = ["SOLD", "RESERVED", "AVAILABLE", "UNAVAILABLE"];

/** The key to a map's colours, and to the corner and prime outlines when the map has them. */
export function StatusLegend({ className, kinds }: { className?: string; kinds?: boolean }) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-grey", className)}>
      {LEGEND_ORDER.map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <StatusSwatch status={s} />
          {STATUS_LABEL[s]}
        </li>
      ))}
      {kinds
        ? (["corner", "prime"] as const).map((c) => (
            <li key={c} className="flex items-center gap-1.5">
              <CategorySwatch category={c} />
              {CATEGORY_NAME[c]} lot
            </li>
          ))
        : null}
    </ul>
  );
}
