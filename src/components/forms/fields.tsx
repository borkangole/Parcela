"use client";

// Small form pieces shared by the bigger forms: a titled card, a labelled field, a native
// select styled like the inputs, a peso amount, and a number with its unit.
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-lg border border-border/80 bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[0.875rem] font-semibold text-ink">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Field({
  label,
  htmlFor,
  note,
  children,
}: {
  label: string;
  htmlFor: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      {children}
      {note ? <p className="text-[0.75rem] text-grey tabular-nums">{note}</p> : null}
    </div>
  );
}

/** A row of quick choices under a field, like "15 days · 20 days". The picked one is dark. */
export function Picks<T extends string | number>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T | null;
  onPick: (v: T) => void;
}) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={v === value}
          onClick={() => onPick(v)}
          className={cn(
            "h-7 rounded-md border px-2 text-[0.75rem] tabular-nums transition-colors",
            v === value ? "border-ink bg-ink text-white" : "border-border/80 text-grey hover:border-ink/40 hover:text-ink",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Select(props: React.ComponentProps<"select">) {
  return (
    <select
      {...props}
      className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
    />
  );
}

export function Money({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[0.875rem] text-grey">
        ₱
      </span>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" className="h-9 pl-7 tabular-nums" />
    </div>
  );
}

export function Suffix({
  id,
  value,
  onChange,
  suffix,
  className,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  suffix: string;
  className?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode="decimal"
        className="h-9 tabular-nums"
        // Room for the unit on the right, sized to it so the number is never hidden.
        style={{ paddingRight: `${suffix.length * 0.5 + 1.25}rem` }}
      />
      <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[0.8125rem] text-grey">
        {suffix}
      </span>
    </div>
  );
}

export function Toggle({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: readonly (readonly [string, string])[];
}) {
  return (
    <div role="group" className="inline-flex rounded-md border border-border/80 bg-muted/50 p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "h-7 rounded-[5px] px-2.5 text-[0.75rem] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === v ? "bg-card text-ink shadow-xs" : "text-grey hover:text-ink",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

