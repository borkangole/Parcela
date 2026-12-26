"use client";

// Reservations agents reported from their phones, waiting for the office. Each lot is already
// held. Make the contract to confirm one, or reject it to put the lot back on sale.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { rejectReport, type ReportResult } from "@/actions/reservations";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { PAYMENT_METHOD_LABEL, type PaymentMethod } from "@/lib/payments";
import type { ReportRow } from "@/lib/queries/reservations";
import { ProofLink } from "@/components/payments/proof-picker";

const reportedAt = (iso: string) =>
  new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function ReportedReservations({ rows }: { rows: ReportRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="reported" className="mb-6 rounded-lg border border-cherry/30 bg-card">
      <header className="border-b border-border/80 px-6 py-4">
        <h2 id="reported" className="text-[0.875rem] font-semibold text-ink">
          Reported by agents <span className="font-normal text-grey">({rows.length})</span>
        </h2>
        <p className="mt-0.5 text-[0.8125rem] text-grey">
          Each lot is held until you answer. Make the contract to confirm it, or reject it to put the lot back on sale.
        </p>
      </header>
      <ul className="divide-y divide-border/70">
        {rows.map((r) => (
          <Row key={r.id} r={r} />
        ))}
      </ul>
    </section>
  );
}

function Row({ r }: { r: ReportRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<ReportResult | null>(null);
  const late = r.countsOn !== new Date(r.reportedAt).toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

  return (
    <li className="px-6 py-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 text-[0.875rem]">
          <p className="font-medium text-ink">
            Lot {r.lotCode} · {r.buyerName}
            <span className="font-normal text-grey"> · {r.site}</span>
          </p>
          <p className="mt-0.5 text-[0.8125rem] text-grey">
            {r.agentName} collected {formatPesoExact(r.amount / 100)} ({PAYMENT_METHOD_LABEL[r.method as PaymentMethod] ?? r.method}
            {r.referenceNo ? ` ${r.referenceNo}` : ""}), receipt {r.receiptNo}
            {r.buyerPhone ? ` · ${r.buyerPhone}` : ""}
          </p>
          <p className="mt-0.5 text-[0.8125rem] text-grey">
            Reported {reportedAt(r.reportedAt)}
            {late ? `, after the cut-off: counts for ${formatDay(r.countsOn)}` : ""}
          </p>
          {r.notes ? <p className="mt-1 text-[0.8125rem] text-ink">“{r.notes}”</p> : null}
          {r.proofId ? (
            <ProofLink proofId={r.proofId} className="mt-1" />
          ) : (
            <p className="mt-1 text-[0.8125rem] text-grey">No proof of payment attached.</p>
          )}
        </div>
        <div className="flex shrink-0 gap-2">
          <Button nativeButton={false} render={<Link href={`/contracts/new?report=${r.id}`} />}>
            Make the contract
          </Button>
          <Button variant="outline" onClick={() => setRejecting((v) => !v)} aria-expanded={rejecting}>
            Reject
          </Button>
        </div>
      </div>
      {rejecting ? (
        <form
          className="mt-3 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            setResult(null);
            start(async () => {
              const res = await rejectReport({ id: r.id, reason });
              setResult(res);
              if (res.ok) router.refresh();
            });
          }}
        >
          <Textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder="Why? The agent sees this. e.g. The receipt number doesn't match our booklet."
            aria-label="Why it's rejected"
          />
          <div className="flex items-center gap-3">
            <Button type="submit" variant="outline" disabled={pending || reason.trim().length < 3}>
              {pending ? "Rejecting…" : `Reject and free Lot ${r.lotCode}`}
            </Button>
            {result && !result.ok ? (
              <p role="alert" className="text-[0.8125rem] text-cherry">
                {result.error}
              </p>
            ) : null}
          </div>
        </form>
      ) : null}
    </li>
  );
}
