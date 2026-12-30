"use client";

// The 3 notices on a lapsed reservation or a contract in default, and forfeiting after them.
// One step is open at a time. Everything is checked again on the server.
import { Check, Printer } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { type ForfeitureResult, forfeitContract, sendNotice, withdrawNotice } from "@/actions/forfeiture";
import { Picks } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDay } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { type Forfeiture, NOTICE_DELIVERIES, NOTICE_DELIVERY_LABEL, type NoticeDelivery, type NoticeNumber, ORDINAL } from "@/lib/notices";
import { cn } from "@/lib/utils";

const peso = (c: number) => formatPesoExact(c / 100);
const NUMBERS: NoticeNumber[] = [1, 2, 3];

export function ForfeitureSteps({
  contractId,
  lotCode,
  forfeiture: f,
  paid,
  pending: waiting,
  twoYearsPaid,
}: {
  contractId: string;
  lotCode: string;
  forfeiture: Forfeiture;
  paid: number; // centavos, verified
  pending: number; // centavos, waiting to be verified
  twoYearsPaid: boolean;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ForfeitureResult | null>(null);
  const [delivery, setDelivery] = useState<NoticeDelivery | null>(null);
  const [asking, setAsking] = useState<"withdraw" | "forfeit" | null>(null);
  const [reason, setReason] = useState("");
  const last = f.sent.at(-1);

  const run = (action: () => Promise<ForfeitureResult>) => {
    setResult(null);
    start(async () => {
      const r = await action();
      setResult(r);
      if (r.ok) {
        setAsking(null);
        setDelivery(null);
        setReason("");
      }
    });
  };

  return (
    <section id="notices" className="scroll-mt-6 rounded-lg border border-border/80 bg-card">
      <div className="border-b border-border/80 px-6 py-5">
        <h2 className="text-[0.875rem] font-semibold text-ink">Notices before forfeiting</h2>
        <p className="mt-1 text-[0.8125rem] text-grey">
          {f.reason === "RESERVATION_LAPSED"
            ? `The reservation lapsed ${formatDay(f.since)}. ${peso(f.amount)} is needed for the sale to go ahead.`
            : `${f.missed} payments missed since ${formatDay(f.since)}: ${peso(f.amount)} past due.`}{" "}
          The buyer gets 3 notices before Lot {lotCode} can be taken back. If they pay, the notices stop.
        </p>
      </div>

      <ol className="grid divide-border/80 max-md:divide-y md:grid-cols-3 md:divide-x">
        {NUMBERS.map((n) => {
          const sent = f.sent.find((s) => s.number === n);
          const isNext = f.next === n;
          return (
            <li key={n} className="px-6 py-5 text-[0.8125rem]">
              <p className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full text-[0.75rem] font-semibold tabular-nums",
                    sent ? "bg-ink text-white" : isNext && f.ready ? "bg-cherry text-white" : "bg-muted text-grey",
                  )}
                >
                  {sent ? <Check className="size-3.5" /> : n}
                </span>
                <span className={cn("text-[0.875rem] font-medium", sent || isNext ? "text-ink" : "text-grey")}>{ORDINAL[n]} notice</span>
              </p>
              {sent ? (
                <div className="mt-2.5 space-y-0.5 text-grey">
                  <p>
                    Sent <span className="text-ink">{formatDay(sent.issuedOn)}</span>, {NOTICE_DELIVERY_LABEL[sent.delivery].toLowerCase()}
                  </p>
                  <p className="pt-1.5">
                    <Link
                      href={`/contracts/${contractId}/notices/${sent.id}`}
                      className="inline-flex items-center gap-1.5 rounded-sm font-medium text-ink underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Printer className="size-3.5" aria-hidden />
                      Print the letter
                    </Link>
                  </p>
                </div>
              ) : (
                <p className={cn("mt-2.5", isNext && f.ready ? "font-medium text-cherry" : "text-grey")}>
                  {isNext ? (f.ready ? "Due now" : `From ${formatDay(f.nextOn)}`) : `After the ${ORDINAL[(n - 1) as NoticeNumber]}`}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <div className="space-y-4 border-t border-border/80 px-6 py-5 text-[0.8125rem]">
        {waiting > 0 ? (
          <p className="text-ink">
            {peso(waiting)} is waiting to be verified. Check it under Payments first: it may settle this.
          </p>
        ) : !f.ready ? (
          <p className="text-grey">
            {f.next === "FORFEIT"
              ? `The buyer still has time to pay. It can be forfeited from ${formatDay(f.nextOn)}.`
              : `Nothing to do until ${formatDay(f.nextOn)}, when the ${ORDINAL[f.next]} notice is due.`}
          </p>
        ) : f.next !== "FORFEIT" ? (
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="font-medium text-ink">How are you sending the {ORDINAL[f.next]} notice?</p>
              <Picks
                label="How the notice is sent"
                options={NOTICE_DELIVERIES.map((d) => [d, NOTICE_DELIVERY_LABEL[d]] as const)}
                value={delivery}
                onPick={setDelivery}
              />
            </div>
            <Button
              className="h-9"
              disabled={pending || !delivery}
              onClick={() => run(() => sendNotice({ id: contractId, number: f.next, delivery }))}
            >
              {pending ? "Saving…" : `Make the ${ORDINAL[f.next]} notice`}
            </Button>
          </div>
        ) : twoYearsPaid ? (
          <p className="text-ink">
            This buyer has paid two years of installments, so the Maceda Law (RA 6552) gives part of it back and the payments
            can&apos;t just be kept. Use Cancel contract below and enter the refund.
          </p>
        ) : asking === "forfeit" ? (
          <div className="space-y-3">
            <p className="text-ink">
              Forfeit this contract? It ends now{paid > 0 ? `, the ${peso(paid)} already paid is kept` : ""}, and Lot {lotCode} goes back
              on sale. This can&apos;t be undone.
            </p>
            {f.reason === "PAYMENTS_MISSED" ? <LawNote /> : null}
            <div className="flex gap-2">
              <Button variant="destructive" disabled={pending} onClick={() => run(() => forfeitContract({ id: contractId }))}>
                {pending ? "Forfeiting…" : "Forfeit contract"}
              </Button>
              <Button variant="ghost" disabled={pending} onClick={() => setAsking(null)}>
                Keep it
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="max-w-[44rem] space-y-1">
              <p className="text-ink">All 3 notices were sent and the time to pay has run out.</p>
              {f.reason === "PAYMENTS_MISSED" ? <LawNote /> : null}
            </div>
            <Button variant="destructive" className="h-9" onClick={() => setAsking("forfeit")}>
              Forfeit…
            </Button>
          </div>
        )}

        {last && asking === "withdraw" ? (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => withdrawNotice({ id: contractId, noticeId: last.id, reason }));
            }}
          >
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={`Why withdraw the ${ORDINAL[last.number]} notice?`}
              aria-label={`Why withdraw the ${ORDINAL[last.number]} notice?`}
              className="h-9 max-w-80 flex-1"
              autoFocus
            />
            <Button type="submit" variant="outline" className="h-9" disabled={pending || reason.trim().length < 5}>
              Withdraw
            </Button>
            <Button type="button" variant="ghost" className="h-9" disabled={pending} onClick={() => setAsking(null)}>
              Keep it
            </Button>
          </form>
        ) : last && asking === null ? (
          <button
            type="button"
            onClick={() => {
              setResult(null);
              setAsking("withdraw");
            }}
            className="rounded-sm text-grey underline underline-offset-4 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
          >
            Sent by mistake? Withdraw the {ORDINAL[last.number]} notice
          </button>
        ) : null}

        {result ? (
          <p role="status" className={result.ok ? "text-ink" : "text-cherry"}>
            {result.ok ? result.message : result.error}
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** The law's own timing for a buyer on installments, which can be longer than the 3 notices. */
function LawNote() {
  return (
    <p className="text-grey">
      Check with AAA Realty&apos;s lawyer first. For a buyer on installments, the Maceda Law (RA 6552) asks for at least 60 days of grace, then
      30 days after they receive a notarized notice of cancellation.
    </p>
  );
}
