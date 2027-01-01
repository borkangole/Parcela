"use client";

// The panel for one inquiry (or a new one): call or text the client, update the inquiry,
// and see its history. Slides in from the right on a computer, up from the bottom on a phone.
import { MessageSquare, Phone } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { deleteInquiry } from "@/actions/delete";
import { DeleteRecord } from "@/components/people/delete-record";
import { History } from "@/components/people/history";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { describeInquiryEvent } from "@/lib/audit-text";
import { describeFollowUp } from "@/lib/dates";
import { INQUIRY_SOURCE_LABEL, INQUIRY_STATUS_LABEL, type InquiryStatus, isOpen } from "@/lib/inquiries";
import type { AgentOption, InquiryRow, LotOption } from "@/lib/queries/inquiries";
import type { AuditEvent } from "@/lib/queries/people";
import { cn } from "@/lib/utils";
import { InquiryForm } from "./inquiry-form";

export function InquirySheet({
  mode,
  inquiry,
  events,
  lots,
  agents,
  today,
  side = "right",
  defaultLotId,
  canReport = true,
  onClose,
  onCreated,
  onDeleted,
}: {
  mode: "new" | "edit" | "closed";
  inquiry: InquiryRow | null;
  events: AuditEvent[];
  lots: LotOption[];
  agents?: AgentOption[];
  today: string;
  side?: "right" | "bottom";
  defaultLotId?: string;
  /** An agent may report a reservation from it. Off: the office reserves, so the sheet says so. */
  canReport?: boolean;
  onClose: () => void;
  /** After a new one is saved; message is what to tell the person ("Ana Cruz was added."). */
  onCreated: (id: string, message: string) => void;
  /** The office's pages only: shows Delete, and says what happened once it's gone. */
  onDeleted?: (message: string) => void;
}) {
  const heading = useRef<HTMLElement>(null);
  const [message, setMessage] = useState<{ id: string; text: string } | null>(null);

  return (
    <Sheet
      open={mode !== "closed"}
      onOpenChange={(o) => {
        if (!o) {
          setMessage(null);
          onClose();
        }
      }}
    >
      <SheetContent
        side={side}
        initialFocus={heading}
        overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
        className={cn(
          "gap-0 overflow-y-auto p-0",
          side === "right"
            ? "data-[side=right]:w-full data-[side=right]:sm:max-w-[30rem]"
            : "max-h-[92dvh] rounded-t-2xl",
        )}
      >
        {mode === "new" ? (
          <>
            <header ref={heading} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
              <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">New inquiry</p>
              <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
                Someone&apos;s interested
              </SheetTitle>
              <SheetDescription className="mt-2 text-[0.875rem] text-grey">
                Who they are, what they want, and when to follow up.
              </SheetDescription>
            </header>
            <div className="px-6 py-6">
              <InquiryForm
                lots={lots}
                agents={agents}
                today={today}
                defaultLotId={defaultLotId}
                onSaved={(r) => {
                  setMessage({ id: r.id, text: r.message });
                  onCreated(r.id, r.message);
                }}
              />
            </div>
          </>
        ) : inquiry ? (
          <Details
            key={inquiry.id}
            inquiry={inquiry}
            events={events}
            lots={lots}
            agents={agents}
            today={today}
            canReport={canReport}
            headingRef={heading}
            message={message?.id === inquiry.id ? message.text : null}
            onMessage={(text) => setMessage({ id: inquiry.id, text })}
            onDeleted={onDeleted}
          />
        ) : (
          <div className="space-y-3 p-6">
            <SheetTitle className="sr-only">Loading inquiry</SheetTitle>
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-7 w-48" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Details({
  inquiry,
  events,
  lots,
  agents,
  today,
  canReport,
  headingRef,
  message,
  onMessage,
  onDeleted,
}: {
  inquiry: InquiryRow;
  events: AuditEvent[];
  lots: LotOption[];
  agents?: AgentOption[];
  today: string;
  canReport: boolean;
  headingRef: React.RefObject<HTMLElement | null>;
  message: string | null;
  onMessage: (text: string) => void;
  onDeleted?: (message: string) => void;
}) {
  const tel = inquiry.phone?.replace(/[^\d+]/g, "");
  return (
    <>
      <header ref={headingRef} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
          Inquiry{agents ? ` · ${inquiry.agentName}` : ""}
        </p>
        <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          {inquiry.clientName}
        </SheetTitle>
        <SheetDescription className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.875rem] text-grey">
          <InquiryStatusBadge status={inquiry.status} />
          {inquiry.lotCode ? (
            <>
              <span aria-hidden>·</span>
              <span className="text-ink">Lot {inquiry.lotCode}</span>
            </>
          ) : null}
          {inquiry.source ? (
            <>
              <span aria-hidden>·</span>
              <span>{INQUIRY_SOURCE_LABEL[inquiry.source]}</span>
            </>
          ) : null}
        </SheetDescription>

        {tel ? (
          <div className="mt-4 flex gap-2">
            <a
              href={`tel:${tel}`}
              className="flex h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-ink text-[0.875rem] font-medium text-white transition-colors hover:bg-ink-2"
            >
              <Phone className="size-4" />
              Call {inquiry.phone}
            </a>
            <a
              href={`sms:${tel}`}
              aria-label={`Text ${inquiry.clientName}`}
              className="flex size-10 items-center justify-center rounded-lg border border-border/80 text-ink transition-colors hover:bg-muted/60"
            >
              <MessageSquare className="size-4" />
            </a>
          </div>
        ) : null}

        {isOpen(inquiry.status) && !agents && !canReport ? (
          <p className="mt-2 rounded-md bg-muted/60 px-3 py-2 text-[0.8125rem] text-ink">
            Ready to reserve? Tell the office. They take the reservation fee and reserve the lot under your name.
          </p>
        ) : isOpen(inquiry.status) ? (
          // The office makes the contract; an agent reports the reservation they collected.
          <Link
            href={agents ? `/contracts/new?inquiry=${inquiry.id}` : `/agent?reserve=${inquiry.id}`}
            className="mt-2 flex h-10 items-center justify-center rounded-lg border border-border/80 text-[0.875rem] font-medium text-ink transition-colors hover:bg-muted/60"
          >
            {agents ? "Reserve a lot" : "Report a reservation"} for {inquiry.clientName.split(" ")[0]}
          </Link>
        ) : null}

        {agents && inquiry.sharedWith.length ? (
          <p className="mt-4 rounded-md border border-cherry/30 bg-cherry/5 px-3 py-2 text-[0.8125rem] text-ink">
            Same phone number as an open inquiry with {inquiry.sharedWith.join(" and ")}. Decide who handles this client
            before a sale, so the commission goes to the right agent.
          </p>
        ) : null}
        {message ? (
          <p role="status" className="mt-4 text-[0.8125rem] text-grey">
            {message}
          </p>
        ) : null}
      </header>

      <div className="border-b border-border/80 px-6 py-6">
        <InquiryForm
          key={[inquiry.status, inquiry.followUpOn, inquiry.lotId, inquiry.agentId, inquiry.updatedAt].join("|")}
          inquiry={inquiry}
          lots={lots}
          agents={agents}
          today={today}
          onSaved={(r) => onMessage(r.message)}
        />
      </div>

      {inquiry.notes ? (
        <section className="border-b border-border/80 px-6 py-5">
          <h3 className="text-[0.8125rem] font-medium text-ink">Latest note</h3>
          <p className="mt-1.5 text-[0.875rem] whitespace-pre-line text-ink">{inquiry.notes}</p>
        </section>
      ) : null}

      <History events={events} describe={describeInquiryEvent} />

      {onDeleted ? (
        <div className="border-t border-border/80 px-6 py-5">
          <DeleteRecord
            what="this inquiry"
            consequence={`${inquiry.clientName}'s inquiry and its notes are removed from the lists.`}
            action={() => deleteInquiry({ id: inquiry.id })}
            onDeleted={onDeleted}
          />
        </div>
      ) : null}
    </>
  );
}

// ─────────────────────────── Shared pieces ───────────────────────────

export function InquiryStatusBadge({ status }: { status: InquiryStatus }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[0.8125rem]">
      <span
        aria-hidden
        className={cn(
          "size-2 rounded-full",
          status === "NEW" && "border border-ink",
          status === "FOLLOWING_UP" && "bg-ink",
          status === "RESERVED" && "bg-cherry",
          status === "LOST" && "bg-silver",
        )}
      />
      <span className={status === "LOST" ? "text-grey" : "text-ink"}>{INQUIRY_STATUS_LABEL[status]}</span>
    </span>
  );
}

/** "Today", "Tomorrow", "3 days late"… Late ones are cherry: that's past due. */
export function FollowUp({ inquiry, today }: { inquiry: Pick<InquiryRow, "followUpOn" | "status">; today: string }) {
  if (!inquiry.followUpOn || !isOpen(inquiry.status)) return <span className="text-silver">—</span>;
  const f = describeFollowUp(inquiry.followUpOn, today);
  return (
    <span className={cn("tabular-nums", f.late ? "font-medium text-cherry" : f.due ? "font-medium text-ink" : "text-grey")}>
      {f.text}
    </span>
  );
}
