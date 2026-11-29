"use client";

// The Payments page body: this month's figures, the lists, and the record-a-payment panel.
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Chip, Chips } from "@/components/app/chips";
import { PaymentsTable } from "@/components/payments/payments-table";
import { RecordPaymentSheet } from "@/components/payments/record-payment";
import { Button } from "@/components/ui/button";
import { daysBetween, formatDay } from "@/lib/dates";
import { formatPeso, formatPesoExact } from "@/lib/format";
import { penaltySoFar } from "@/lib/payments";
import type { ContractRow, PaymentRow } from "@/lib/queries/contracts";
import { cn } from "@/lib/utils";

type Show = "WAITING" | "ALL" | "VOID" | "LATE";
const peso = (c: number) => formatPesoExact(c / 100);

export function PaymentsWorkspace({
  payments,
  contracts,
  today,
  suggestedReceipt,
  meId,
  canRecord,
  canVerify,
  canVoid,
}: {
  payments: PaymentRow[];
  contracts: ContractRow[];
  today: string;
  suggestedReceipt: string;
  meId: string;
  canRecord: boolean;
  canVerify: boolean;
  canVoid: boolean;
}) {
  const waiting = payments.filter((p) => p.status === "PENDING");
  const voided = payments.filter((p) => p.status === "VOID");
  const late = contracts.filter((c) => c.late > 0).sort((a, b) => (a.lateSince ?? "").localeCompare(b.lateSince ?? ""));
  const [show, setShow] = useState<Show>(waiting.length ? "WAITING" : "ALL");
  const [recording, setRecording] = useState(false);

  const month = today.slice(0, 7);
  const collectedThisMonth = payments
    .filter((p) => p.status === "VERIFIED" && p.paidOn.startsWith(month))
    .reduce((s, p) => s + p.amount, 0);
  const waitingTotal = waiting.reduce((s, p) => s + p.amount, 0);
  const lateTotal = late.reduce((s, c) => s + c.late, 0);

  const payable = contracts
    .filter((c) => c.status === "RESERVED" || c.status === "ACTIVE")
    .map((c) => ({ id: c.id, contractNo: c.contractNo, lotCode: c.lotCode, buyerName: c.buyerName, paid: c.paid, pending: c.pending, lines: c.lines }));

  const list = show === "WAITING" ? waiting : show === "VOID" ? voided : payments;

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 overflow-hidden rounded-lg border border-border/80 bg-card sm:grid-cols-3">
        <Figure label="Collected this month" value={formatPeso(Math.round(collectedThisMonth / 100))} note="Verified payments only" />
        <Figure
          label="Waiting to be verified"
          value={formatPeso(Math.round(waitingTotal / 100))}
          note={`${waiting.length} ${waiting.length === 1 ? "payment" : "payments"}`}
          className="sm:border-l"
        />
        <Figure
          label="Late"
          value={formatPeso(Math.round(lateTotal / 100))}
          note={`${late.length} ${late.length === 1 ? "account" : "accounts"}`}
          danger={lateTotal > 0}
          className="sm:border-l"
        />
      </section>

      <section className="min-w-0 rounded-lg border border-border/80 bg-card">
        <div className="flex flex-col gap-4 border-b border-border/80 p-6 sm:flex-row sm:items-center sm:justify-between">
          <Chips label="Show">
            <Chip active={show === "WAITING"} onClick={() => setShow("WAITING")} count={waiting.length}>
              To verify
            </Chip>
            <Chip active={show === "ALL"} onClick={() => setShow("ALL")} count={payments.length}>
              All payments
            </Chip>
            <Chip active={show === "VOID"} onClick={() => setShow("VOID")} count={voided.length}>
              Voided
            </Chip>
            <Chip active={show === "LATE"} onClick={() => setShow("LATE")} count={late.length}>
              Late accounts
            </Chip>
          </Chips>
          {canRecord ? (
            <Button className="h-9" onClick={() => setRecording(true)} disabled={payable.length === 0}>
              <Plus />
              Record payment
            </Button>
          ) : null}
        </div>

        {show === "LATE" ? (
          late.length === 0 ? (
            <Empty>Nobody is behind on their payments.</Empty>
          ) : (
            <LateAccounts contracts={late} today={today} />
          )
        ) : list.length === 0 ? (
          <Empty>
            {show === "WAITING"
              ? "Nothing to verify. Every recorded payment has been checked."
              : show === "VOID"
                ? "No voided payments."
                : payable.length === 0
                  ? "No payments yet. Reserve a lot first; its payments are recorded here."
                  : "No payments yet. Record one when money comes in."}
          </Empty>
        ) : (
          <PaymentsTable payments={list} showContract canVerify={canVerify} canVoid={canVoid} meId={meId} />
        )}
      </section>

      <RecordPaymentSheet
        open={recording}
        onClose={() => setRecording(false)}
        contracts={payable}
        today={today}
        suggestedReceipt={suggestedReceipt}
        canVerify={canVerify}
      />
    </div>
  );
}

function LateAccounts({ contracts, today }: { contracts: ContractRow[]; today: string }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[44rem] text-[0.875rem]">
        <thead>
          <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
            <th className="py-3 pr-3 pl-6 font-normal">Buyer</th>
            <th className="px-3 py-3 text-right font-normal">Late</th>
            <th className="px-3 py-3 font-normal">Since</th>
            <th className="px-3 py-3 text-right font-normal">Penalty so far</th>
            <th className="py-3 pr-6 pl-3 font-normal">Phone</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {contracts.map((c) => {
            const days = c.lateSince ? daysBetween(c.lateSince, today) : 0;
            const penalty = penaltySoFar(c.late, c.lateSince, c.penaltyRate, today);
            return (
              <tr key={c.id}>
                <td className="py-3 pr-3 pl-6">
                  <Link href={`/contracts/${c.id}`} className="font-medium text-ink underline-offset-4 hover:underline">
                    {c.buyerName}
                  </Link>
                  <p className="mt-0.5 text-[0.75rem] text-grey">
                    Lot {c.lotCode} · {c.contractNo}
                  </p>
                </td>
                <td className="px-3 py-3 text-right font-medium text-cherry tabular-nums">{peso(c.late)}</td>
                <td className="px-3 py-3 text-ink tabular-nums">
                  {c.lateSince ? formatDay(c.lateSince) : "—"}
                  <p className="mt-0.5 text-[0.75rem] text-grey">{days} days</p>
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {c.penaltyRate ? (
                    <>
                      <span className="text-ink">{peso(penalty)}</span>
                      <p className="mt-0.5 text-[0.75rem] text-grey">{c.penaltyRate}% a month</p>
                    </>
                  ) : (
                    <span className="text-grey">No penalty in contract</span>
                  )}
                </td>
                <td className="py-3 pr-6 pl-3 tabular-nums">
                  {c.buyerPhone ? (
                    <a href={`tel:${c.buyerPhone.replace(/[^\d+]/g, "")}`} className="text-ink underline-offset-4 hover:underline">
                      {c.buyerPhone}
                    </a>
                  ) : (
                    <span className="text-silver">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Figure({
  label,
  value,
  note,
  danger,
  className,
}: {
  label: string;
  value: string;
  note?: string;
  danger?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("border-border/80 px-6 py-5 max-sm:not-last:border-b", className)}>
      <p className="font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">{label}</p>
      <p className={cn("mt-1.5 text-[1.375rem] font-semibold tracking-[-0.01em] tabular-nums", danger ? "text-cherry" : "text-ink")}>
        {value}
      </p>
      {note ? <p className="mt-0.5 text-[0.75rem] text-grey">{note}</p> : null}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-6 py-14 text-center text-[0.875rem] text-grey">{children}</p>;
}
