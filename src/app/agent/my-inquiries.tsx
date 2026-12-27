"use client";

// An agent's inquiries, on their phone: today's follow-ups first, then the rest.
// One big button to log a new one. Tap a client to call, text, or update them.
import { CircleCheck, Phone, Plus, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { FollowUp, InquirySheet, InquiryStatusBadge } from "@/components/inquiries/inquiry-sheet";
import { Button } from "@/components/ui/button";
import { isOpen } from "@/lib/inquiries";
import { cn } from "@/lib/utils";
import type { InquiryRow, LotOption } from "@/lib/queries/inquiries";
import type { AuditEvent } from "@/lib/queries/people";

export function MyInquiries({
  firstName,
  inquiries,
  events,
  lots,
  today,
  startLotId,
  startOpenId,
  reminders,
  report,
}: {
  firstName: string;
  /** Reservations ending soon, shown right under the greeting. */
  reminders?: React.ReactNode;
  /** Reporting a reservation, shown under the New inquiry button. */
  report?: React.ReactNode;
  inquiries: InquiryRow[];
  events: AuditEvent[];
  lots: LotOption[];
  today: string;
  startLotId?: string;
  /** Open this inquiry on arrival (from the calendar: /agent?open=…). */
  startOpenId?: string;
}) {
  const [open, setOpen] = useState<string | null>(startLotId ? "new" : (startOpenId ?? null));
  const [lotForNew, setLotForNew] = useState(startLotId);
  // A new inquiry closes the form and says so here, at the top of the list, with its card marked.
  const [added, setAdded] = useState<{ id: string; text: string } | null>(null);
  // The app keeps this tab as it was when the agent comes back to it (from the Lots tab's
  // "Add an inquiry", or the calendar), so a new ?lot= or ?open= in the address opens the form
  // here too, not only on a fresh page load.
  // Closing the form takes them out of the address, so it doesn't open again by itself.
  const params = useSearchParams();
  const asked = `${params.get("lot") ?? ""}|${params.get("open") ?? ""}|${startLotId ?? ""}|${startOpenId ?? ""}`;
  const [seen, setSeen] = useState(asked);
  if (seen !== asked) {
    setSeen(asked);
    if (params.get("lot") && startLotId) {
      setLotForNew(startLotId);
      setOpen("new");
    } else if (params.get("open") && startOpenId) setOpen(startOpenId);
  }

  const byFollowUp = (a: InquiryRow, b: InquiryRow) => (a.followUpOn ?? "9999").localeCompare(b.followUpOn ?? "9999");
  const openOnes = inquiries.filter((r) => isOpen(r.status));
  const due = openOnes.filter((r) => r.followUpOn && r.followUpOn <= today).sort(byFollowUp);
  const later = openOnes.filter((r) => !r.followUpOn || r.followUpOn > today).sort(byFollowUp);
  const reserved = inquiries.filter((r) => r.status === "RESERVED");
  const lost = inquiries.filter((r) => r.status === "LOST");

  const openRow = open && open !== "new" ? (inquiries.find((r) => r.id === open) ?? null) : null;

  function close() {
    setOpen(null);
    setLotForNew(undefined);
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }

  return (
    <div className="dash-enter space-y-8">
      <div>
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Hi, {firstName}</p>
        <h1 className="mt-2 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          {due.length === 0 ? "No follow-ups today" : `${due.length} to follow up today`}
        </h1>
        <p className="mt-1 text-[0.875rem] text-grey">
          {openOnes.length} open {openOnes.length === 1 ? "inquiry" : "inquiries"}
          {reserved.length ? ` · ${reserved.length} reserved` : ""}
        </p>
      </div>

      {added ? (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-900"
        >
          <CircleCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" />
          <p className="flex-1 text-[0.9375rem]">
            <span className="font-semibold">{added.text}</span> It&apos;s in your list below. Tap it to call or update.
          </p>
          <button
            type="button"
            aria-label="Close this message"
            onClick={() => setAdded(null)}
            className="-m-1 flex size-9 shrink-0 items-center justify-center rounded-md text-emerald-800 outline-none hover:bg-emerald-100 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-5" />
          </button>
        </div>
      ) : null}

      {reminders}

      <Button size="lg" className="h-12 w-full text-[0.9375rem]" onClick={() => setOpen("new")}>
        <Plus />
        New inquiry
      </Button>

      {report}

      {inquiries.length === 0 ? (
        <p className="rounded-lg bg-muted/60 px-5 py-8 text-center text-[0.875rem] text-grey">
          When someone asks about a lot, log them here. Parcela reminds you when to follow up.
        </p>
      ) : null}

      <Group title="Follow up today" items={due} today={today} onOpen={setOpen} marked={added?.id} />
      <Group title="Coming up" items={later} today={today} onOpen={setOpen} marked={added?.id} />
      <Group title="Reserved" items={reserved} today={today} onOpen={setOpen} marked={added?.id} />
      {lost.length ? (
        <details className="group">
          <summary className="cursor-pointer list-none text-[0.875rem] font-semibold text-ink">
            Lost <span className="font-normal text-grey">({lost.length})</span>
            <span className="ml-2 text-[0.8125rem] font-normal text-grey group-open:hidden">Show</span>
          </summary>
          <div className="mt-3">
            <Cards items={lost} today={today} onOpen={setOpen} />
          </div>
        </details>
      ) : null}

      <InquirySheet
        side="bottom"
        mode={open === "new" ? "new" : open ? "edit" : "closed"}
        inquiry={openRow}
        events={openRow ? events.filter((e) => e.entityId === openRow.id) : []}
        lots={lots}
        today={today}
        defaultLotId={lotForNew}
        // No report form: agents bring leads here, and the office reserves.
        canReport={Boolean(report)}
        onClose={close}
        onCreated={(id, text) => {
          close();
          setAdded({ id, text });
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
      />
    </div>
  );
}

function Group({
  title,
  items,
  today,
  onOpen,
  marked,
}: {
  title: string;
  items: InquiryRow[];
  today: string;
  onOpen: (id: string) => void;
  /** The one just added, outlined so the agent sees where it went. */
  marked?: string;
}) {
  if (items.length === 0) return null;
  return (
    <section>
      <h2 className="mb-3 text-[0.875rem] font-semibold text-ink">
        {title} <span className="font-normal text-grey">({items.length})</span>
      </h2>
      <Cards items={items} today={today} onOpen={onOpen} marked={marked} />
    </section>
  );
}

function Cards({
  items,
  today,
  onOpen,
  marked,
}: {
  items: InquiryRow[];
  today: string;
  onOpen: (id: string) => void;
  marked?: string;
}) {
  return (
    <ul className="space-y-2">
      {items.map((r) => {
        const tel = r.phone?.replace(/[^\d+]/g, "");
        return (
          <li
            key={r.id}
            className={cn(
              "flex items-stretch overflow-hidden rounded-lg border bg-card",
              r.id === marked ? "border-emerald-500 ring-2 ring-emerald-500/30" : "border-border/80",
            )}
          >
            <button
              type="button"
              onClick={() => onOpen(r.id)}
              className="min-w-0 flex-1 px-4 py-3 text-left transition-colors outline-none active:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="truncate text-[0.9375rem] font-semibold text-ink">{r.clientName}</p>
                <span className="shrink-0 text-[0.8125rem]">
                  {isOpen(r.status) ? <FollowUp inquiry={r} today={today} /> : <InquiryStatusBadge status={r.status} />}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[0.8125rem] text-grey">
                {r.lotCode ? `Lot ${r.lotCode}` : "No lot yet"}
                {r.notes ? ` · ${r.notes}` : ""}
              </p>
            </button>
            {tel ? (
              <a
                href={`tel:${tel}`}
                aria-label={`Call ${r.clientName}`}
                className="flex w-14 shrink-0 items-center justify-center border-l border-border/80 text-ink transition-colors active:bg-muted/60"
              >
                <Phone className="size-[1.125rem]" />
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
