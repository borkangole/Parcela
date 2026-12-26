"use client";

// A list of payments with their state (waiting, verified, voided) and the actions an
// admin can take: verify one, or void one with a reason.
import { Check, Printer } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { type PaymentResult, verifyPayment, voidPayment } from "@/actions/payments";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatDay } from "@/lib/dates";
import { formatDateTime, formatPesoExact } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/payments";
import type { PaymentRow } from "@/lib/queries/contracts";
import { cn } from "@/lib/utils";
import { ProofLink } from "@/components/payments/proof-picker";

const peso = (c: number) => formatPesoExact(c / 100);

export function PaymentsTable({
  payments,
  showContract,
  canVerify,
  canVoid,
  meId,
}: {
  payments: PaymentRow[];
  showContract: boolean;
  canVerify: boolean;
  canVoid: boolean;
  meId: string;
}) {
  const [result, setResult] = useState<PaymentResult | null>(null);
  const [voiding, setVoiding] = useState<PaymentRow | null>(null);
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);

  function verify(p: PaymentRow) {
    setResult(null);
    setBusy(p.id);
    start(async () => {
      setResult(await verifyPayment({ id: p.id }));
      setBusy(null);
    });
  }

  // Print, verify and void, the same on a wide screen and on a phone.
  function actions(p: PaymentRow) {
    return (
      <>
        <div className="flex justify-end gap-2">
          <Button
            size="icon-sm"
            variant="ghost"
            nativeButton={false}
            title="Print receipt"
            render={<Link href={`/payments/${p.id}/receipt`} aria-label={`Print receipt ${p.receiptNo}`} />}
          >
            <Printer />
          </Button>
          {p.status === "PENDING" && canVerify ? (
            <Button size="sm" onClick={() => verify(p)} disabled={pending}>
              {busy === p.id ? "Verifying…" : "Verify"}
            </Button>
          ) : null}
          {p.status !== "VOID" && canVoid ? (
            <Button size="sm" variant="ghost" onClick={() => setVoiding(p)} disabled={pending}>
              Void
            </Button>
          ) : null}
        </div>
        {p.status === "PENDING" && p.recordedById === meId && canVerify ? (
          <p className="mt-1 text-right text-[0.6875rem] text-grey">You recorded this one</p>
        ) : null}
      </>
    );
  }

  return (
    <>
      {result ? (
        <p role="status" className={cn("border-b border-border/80 px-6 py-3 text-[0.8125rem]", result.ok ? "bg-muted/50 text-ink" : "text-cherry")}>
          {result.ok ? result.message : result.error}
        </p>
      ) : null}
      <ul className="divide-y divide-border/60 md:hidden">
        {payments.map((p) => {
          const voided = p.status === "VOID";
          return (
            <li key={p.id} className={cn("px-6 py-4 text-[0.875rem]", voided && "text-grey")}>
              <div className="flex items-baseline justify-between gap-4">
                <p className="text-[0.8125rem] tabular-nums">
                  {formatDay(p.paidOn)} · <span className={cn("font-mono", voided && "line-through")}>{p.receiptNo}</span>
                </p>
                <p className={cn("font-medium tabular-nums", voided ? "line-through" : "text-ink")}>{peso(p.amount)}</p>
              </div>
              {showContract ? (
                <p className="mt-1">
                  <Link href={`/contracts/${p.contractId}`} className="text-ink underline-offset-4 hover:underline">
                    {p.buyerName}
                  </Link>
                  <span className="text-[0.75rem] text-grey">
                    {" "}
                    · Lot {p.lotCode} · {p.contractNo}
                  </span>
                </p>
              ) : null}
              <p className="mt-0.5 text-[0.75rem] text-grey">
                {PAYMENT_METHOD_LABEL[p.method]}
                {p.referenceNo ? <span className="font-mono"> · {p.referenceNo}</span> : null}
                {p.proofId ? (
                  <>
                    {" · "}
                    <ProofLink proofId={p.proofId} className="text-[0.75rem]" />
                  </>
                ) : null}
              </p>
              <div className="mt-3 flex items-start justify-between gap-4 text-[0.8125rem]">
                <Status payment={p} />
                <div className="shrink-0">
                  {actions(p)}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="relative hidden overflow-x-auto md:block">
        <table className="w-full min-w-[52rem] text-[0.875rem]">
          <thead>
            <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
              <th className="py-3 pr-3 pl-6 font-normal">Paid</th>
              <th className="px-3 py-3 font-normal">Receipt</th>
              {showContract ? <th className="px-3 py-3 font-normal">Buyer</th> : null}
              <th className="px-3 py-3 text-right font-normal">Amount</th>
              <th className="px-3 py-3 font-normal">How</th>
              <th className="px-3 py-3 font-normal">Status</th>
              <th className="py-3 pr-6 pl-3 text-right font-normal">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {payments.map((p) => (
              <tr key={p.id} className={cn(p.status === "VOID" && "text-grey")}>
                <td className="py-3 pr-3 pl-6 tabular-nums">{formatDay(p.paidOn)}</td>
                <td className="px-3 py-3">
                  <span className={cn("font-mono whitespace-nowrap", p.status === "VOID" ? "line-through" : "text-ink")}>{p.receiptNo}</span>
                </td>
                {showContract ? (
                  <td className="px-3 py-3">
                    <Link href={`/contracts/${p.contractId}`} className="text-ink underline-offset-4 hover:underline">
                      {p.buyerName}
                    </Link>
                    <p className="mt-0.5 text-[0.75rem] text-grey">
                      Lot {p.lotCode} · {p.contractNo}
                    </p>
                  </td>
                ) : null}
                <td className={cn("px-3 py-3 text-right font-medium tabular-nums", p.status === "VOID" ? "line-through" : "text-ink")}>
                  {peso(p.amount)}
                </td>
                <td className="px-3 py-3">
                  <p className={p.status === "VOID" ? "" : "text-ink"}>{PAYMENT_METHOD_LABEL[p.method]}</p>
                  {p.referenceNo ? <p className="mt-0.5 font-mono text-[0.75rem] text-grey">{p.referenceNo}</p> : null}
                  {p.proofId ? <ProofLink proofId={p.proofId} className="mt-0.5 text-[0.75rem]" /> : null}
                </td>
                <td className="px-3 py-3">
                  <Status payment={p} />
                </td>
                <td className="py-3 pr-6 pl-3">
                  {actions(p)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <VoidDialog
        payment={voiding}
        onClose={() => setVoiding(null)}
        onDone={(r) => {
          setResult(r);
          if (r.ok) setVoiding(null);
        }}
      />
    </>
  );
}

function Status({ payment: p }: { payment: PaymentRow }) {
  if (p.status === "VOID") {
    return (
      <div>
        <p className="text-grey">Voided</p>
        <p className="mt-0.5 max-w-[14rem] truncate text-[0.75rem] text-grey" title={p.voidReason ?? ""}>
          {p.voidReason}
        </p>
      </div>
    );
  }
  if (p.status === "VERIFIED") {
    return (
      <div>
        <p className="inline-flex items-center gap-1 text-ink">
          <Check className="size-3.5" /> Verified
        </p>
        <p className="mt-0.5 text-[0.75rem] text-grey">
          {p.verifiedBy ?? "Someone"} · {formatDateTime(new Date(p.verifiedAt!))}
        </p>
      </div>
    );
  }
  return (
    <div>
      <p className="font-medium text-ink">Waiting to be verified</p>
      <p className="mt-0.5 text-[0.75rem] text-grey">Recorded by {p.recordedBy ?? "someone"}</p>
    </div>
  );
}

function VoidDialog({
  payment,
  onClose,
  onDone,
}: {
  payment: PaymentRow | null;
  onClose: () => void;
  onDone: (r: PaymentResult) => void;
}) {
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <Dialog
      open={payment !== null}
      onOpenChange={(o) => {
        if (!o) {
          setReason("");
          setError(null);
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        {payment ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const r = await voidPayment({ id: payment.id, reason });
                if (!r.ok) return setError(r.error);
                setReason("");
                onDone(r);
              });
            }}
          >
            <DialogTitle>Void receipt {payment.receiptNo}?</DialogTitle>
            <DialogDescription>
              {peso(payment.amount)} from {payment.buyerName} will stop counting toward their balance. The payment stays on
              record, crossed out, with your reason.
            </DialogDescription>
            <div className="space-y-1.5">
              <label htmlFor="void-reason" className="block text-[0.8125rem] font-medium text-ink">
                Why?
              </label>
              <Textarea
                id="void-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder="e.g. Check bounced; entered the wrong amount"
                autoFocus
              />
            </div>
            {error ? <p className="text-[0.8125rem] text-cherry">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
                Keep it
              </Button>
              <Button type="submit" variant="destructive" disabled={pending || reason.trim().length < 5}>
                {pending ? "Voiding…" : "Void payment"}
              </Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
