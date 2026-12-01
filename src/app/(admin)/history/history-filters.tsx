"use client";

// The History page's filters. They live in the address bar, so a filtered view can be
// bookmarked or sent to someone, and Back undoes the last change.
import { Search, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Chip, Chips } from "@/components/app/chips";
import { Select } from "@/components/forms/fields";
import { Input } from "@/components/ui/input";
import { HISTORY_KINDS, type HistoryFilters, type HistoryKind, historyHref, lastDays } from "@/lib/history";
import { cn } from "@/lib/utils";

export function HistoryFilterBar({
  filters,
  counts,
  people,
  today,
}: {
  filters: HistoryFilters;
  counts: Record<HistoryKind | "all", number>;
  people: { id: string; name: string }[];
  today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);

  // Any change starts again from the newest page.
  const go = (change: Partial<HistoryFilters>) =>
    startTransition(() => router.replace(historyHref({ ...filters, ...change, page: 1 }), { scroll: false }));

  // Typing searches after a short pause, not on every key.
  const [sent, setSent] = useState(filters.q);
  useEffect(() => {
    const next = q.trim();
    if (next === filters.q) return;
    const t = setTimeout(() => {
      setSent(next);
      startTransition(() => router.replace(historyHref({ ...filters, q: next, page: 1 }), { scroll: false }));
    }, 300);
    return () => clearTimeout(t);
  }, [q, filters, router]);

  // Back, Forward and "Clear filters" change the search without typing: show what the address says.
  const [seen, setSeen] = useState(filters.q);
  if (filters.q !== seen) {
    setSeen(filters.q);
    if (filters.q !== sent) setQ(filters.q);
  }

  const week = lastDays(today, 7);
  const month = lastDays(today, 30);
  // "Pick dates" stays picked even when the dates happen to match a preset.
  const [picking, setPicking] = useState(false);
  const range = picking
    ? "custom"
    : !filters.from && !filters.to
      ? "any"
      : filters.from === week.from && filters.to === today
        ? "7"
        : filters.from === month.from && filters.to === today
          ? "30"
          : "custom";
  const narrowed = Boolean(filters.kind || filters.who || filters.from || filters.to || filters.q);

  return (
    <div className={cn("space-y-4 border-b border-border/80 p-6 transition-opacity", pending && "opacity-70")} aria-busy={pending}>
      <Chips label="Show">
        <Chip active={!filters.kind} onClick={() => go({ kind: null })} count={counts.all}>
          Everything
        </Chip>
        {HISTORY_KINDS.map(([kind, label]) => (
          <Chip key={kind} active={filters.kind === kind} onClick={() => go({ kind })} count={counts[kind] ?? 0}>
            {label}
          </Chip>
        ))}
      </Chips>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
        <label className="relative block w-full lg:w-72">
          <span className="sr-only">Search the history</span>
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-grey" />
          <Input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Contract, lot, receipt, name…"
            className="h-9 pl-8 [&::-webkit-search-cancel-button]:appearance-none"
          />
        </label>

        <div className="w-full lg:w-48">
          <label htmlFor="h-who" className="mb-1.5 block text-[0.75rem] text-grey">
            Changed by
          </label>
          <Select id="h-who" value={filters.who ?? ""} onChange={(e) => go({ who: e.target.value || null })}>
            <option value="">Anyone</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>

        <div className="w-full lg:w-40">
          <label htmlFor="h-range" className="mb-1.5 block text-[0.75rem] text-grey">
            When
          </label>
          <Select
            id="h-range"
            value={range}
            onChange={(e) => {
              const v = e.target.value;
              setPicking(v === "custom");
              if (v === "any") go({ from: null, to: null });
              else if (v === "7") go(week);
              else if (v === "30") go(month);
              else if (!filters.from || !filters.to) go({ from: filters.from ?? month.from, to: filters.to ?? today });
            }}
          >
            <option value="any">Any time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="custom">Pick dates…</option>
          </Select>
        </div>

        {range === "custom" ? (
          <div className="flex items-end gap-2">
            <div>
              <label htmlFor="h-from" className="mb-1.5 block text-[0.75rem] text-grey">
                From
              </label>
              <Input
                id="h-from"
                type="date"
                value={filters.from ?? ""}
                max={today}
                onChange={(e) => e.target.value && go({ from: e.target.value })}
                className="h-9 w-[9.5rem]"
              />
            </div>
            <div>
              <label htmlFor="h-to" className="mb-1.5 block text-[0.75rem] text-grey">
                To
              </label>
              <Input
                id="h-to"
                type="date"
                value={filters.to ?? ""}
                max={today}
                onChange={(e) => e.target.value && go({ to: e.target.value })}
                className="h-9 w-[9.5rem]"
              />
            </div>
          </div>
        ) : null}

        {narrowed ? (
          <button
            type="button"
            onClick={() => {
              setQ("");
              setSent("");
              setPicking(false);
              startTransition(() => router.replace(pathname, { scroll: false }));
            }}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 self-start rounded-md px-2 whitespace-nowrap text-[0.8125rem] text-grey transition-colors hover:text-ink lg:self-auto"
          >
            <X className="size-3.5" aria-hidden />
            Clear filters
          </button>
        ) : null}
      </div>
    </div>
  );
}
