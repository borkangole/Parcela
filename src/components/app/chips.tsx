"use client";

// Filter buttons in a row: "All 39 · Available 37 · Sold 0". The active one is ink.
import { cn } from "@/lib/utils";

export function Chips({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {children}
    </div>
  );
}

export function Chip({
  active,
  onClick,
  count,
  children,
}: {
  active: boolean;
  onClick: () => void;
  count?: number;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex h-8 items-center gap-2 rounded-md border px-2.5 text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active ? "border-ink bg-ink text-white" : "border-border/80 text-ink hover:border-silver hover:bg-muted/50",
      )}
    >
      {children}
      {count !== undefined ? (
        <span className={cn("tabular-nums", active ? "text-white/60" : "text-grey")}>{count}</span>
      ) : null}
    </button>
  );
}
