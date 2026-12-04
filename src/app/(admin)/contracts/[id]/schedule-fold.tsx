"use client";

// On a phone a 60-month schedule is a long scroll to reach what matters. This folds it to
// what's late, due and coming next; rows marked to fold hide until "Show all" is tapped.
// From tablet width up everything shows, and the button isn't there.
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function ScheduleFold({ folded, total, children }: { folded: number; total: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div data-open={open} className="group/fold">
      {children}
      {folded > 0 ? (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full items-center justify-center gap-1.5 border-t border-border/80 py-3 text-[0.8125rem] font-medium text-ink sm:hidden"
        >
          {open ? "Show less" : `Show all ${total} lines`}
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
