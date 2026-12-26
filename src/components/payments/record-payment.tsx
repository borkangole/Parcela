"use client";

// Record money received: which contract, how much, when, how, and the official receipt.
// Shows exactly which scheduled amounts it will cover before you save.
import { Printer } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { recordPayment } from "@/actions/payments";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { type AllocatedLine, allocate } from "@/lib/contracts";
import { formatDay } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { toCentavos } from "@/lib/money";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod } from "@/lib/payments";
import { cn } from "@/lib/utils";
import { ProofPicker } from "@/components/payments/proof-picker";

export type PayableContract = {
  id: string;
  contractNo: string;
  lotCode: string;
  buyerName: string;
  paid: number; // verified, centavos
  pending: number; // waiting to be verified
  lines: AllocatedLine[];
};

const peso = (c: number) => formatPesoExact(c / 100);

export function RecordPaymentSheet({
  open,
  onClose,
  contracts,
  fixedContractId,
  today,
  suggestedReceipt,
  canVerify,
}: {
  open: boolean;
  onClose: () => void;
  contracts: PayableContract[];
  fixedContractId?: string;
  today: string;
  suggestedReceipt: string;
  canVerify: boolean;
}) {
  const heading = useRef<HTMLElement>(null);
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        initialFocus={heading}
        overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
        className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[30rem]"
      >
        {open ? (
          <Form
            headingRef={heading}
            contracts={contracts}
            fixedContractId={fixedContractId}
            today={today}
            suggestedReceipt={suggestedReceipt}
            canVerify={canVerify}
            onDone={onClose}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function Form({
  headingRef,
  contracts,
  fixedContractId,
  today,
  suggestedReceipt,
  canVerify,
  onDone,
}: {
  headingRef: React.RefObject<HTMLElement | null>;
  contracts: PayableContract[];
  fixedContractId?: string;
  today: string;
  suggestedReceipt: string;
  canVerify: boolean;
  onDone: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ message: string; paymentId?: string } | null>(null);

  const [contractId, setContractId] = useState(fixedContractId ?? "");
  const c = contracts.find((x) => x.id === contractId);
  const [amount, setAmount] = useState("");
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [referenceNo, setReferenceNo] = useState("");
  const [receiptNo, setReceiptNo] = useState(suggestedReceipt);
  const [notes, setNotes] = useState("");
  const [proofId, setProofId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [verifyNow, setVerifyNow] = useState(false);

  // What's owed, counting what's already recorded (verified or waiting).
  const total = c ? c.lines.reduce((s, l) => s + l.amount, 0) : 0;
  const counted = c ? c.paid + c.pending : 0;
  const left = Math.max(total - counted, 0);
  const before = c ? allocate(c.lines, counted, today) : [];
  const nextLine = before.find((l) => l.state !== "PAID");
  const lateTotal = before.filter((l) => l.state === "LATE").reduce((s, l) => s + l.amount - l.paid, 0);

  const amountC = amount.trim() ? toCentavos(amount) : null;
  const amountN = amountC === null ? null : Number(amountC);
  const tooMuch = amountN !== null && amountN > left;
  // Which lines this payment would cover (fully or partly).
  const covers =
    c && amountN && amountN > 0 && !tooMuch
      ? allocate(c.lines, counted + amountN, today)
          .map((l, i) => ({ line: l, gained: l.paid - before[i].paid }))
          .filter((x) => x.gained > 0)
      : [];

  function pickAmount(cents: number) {
    setAmount((cents / 100).toFixed(2));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    start(async () => {
      const r = await recordPayment({
        contractId,
        amount,
        paidOn,
        method,
        referenceNo,
        receiptNo,
        notes,
        verifyNow,
        proofId: proofId ?? undefined,
      });
      if (!r.ok) return setError(r.error);
      setSaved({ message: r.message, paymentId: r.paymentId });
      router.refresh();
    });
  }

  if (saved) {
    return (
      <>
        <header ref={headingRef} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
          <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Payment recorded</p>
          <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
            {amountN ? peso(amountN) : ""} from {c?.buyerName}
          </SheetTitle>
          <SheetDescription className="mt-2 text-[0.875rem] text-grey">{saved.message}</SheetDescription>
        </header>
        <div className="flex flex-wrap gap-2 px-6 py-6">
          {saved.paymentId ? (
            <Button nativeButton={false} render={<Link href={`/payments/${saved.paymentId}/receipt`} />}>
              <Printer />
              Print receipt
            </Button>
          ) : null}
          <Button variant={saved.paymentId ? "outline" : "default"} onClick={onDone}>
            Done
          </Button>
        </div>
      </>
    );
  }

  return (
    <form onSubmit={submit}>
      <header ref={headingRef} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Payment</p>
        <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          Record a payment
        </SheetTitle>
        <SheetDescription className="mt-2 text-[0.875rem] text-grey">
          Money received, with its official receipt. It counts toward the balance once it&apos;s verified.
        </SheetDescription>
      </header>

      <div className="space-y-5 border-b border-border/80 px-6 py-6">
        {fixedContractId && c ? (
          <p className="text-[0.875rem] text-ink">
            {c.contractNo} · Lot {c.lotCode} · {c.buyerName}
          </p>
        ) : (
          <Field label="Contract" htmlFor="p-contract">
            <select
              id="p-contract"
              value={contractId}
              onChange={(e) => {
                setContractId(e.target.value);
                setAmount("");
              }}
              required
              className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            >
              <option value="" disabled>
                Pick the buyer&apos;s contract
              </option>
              {contracts.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.buyerName} · Lot {x.lotCode} · {x.contractNo}
                </option>
              ))}
            </select>
          </Field>
        )}

        {c ? (
          <p className="text-[0.8125rem] text-grey tabular-nums">
            {peso(left)} left to pay{c.pending ? `, after ${peso(c.pending)} waiting to be verified` : ""}.
          </p>
        ) : null}

        <Field label="Amount" htmlFor="p-amount">
          <div className="relative">
            <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[0.875rem] text-grey">
              ₱
            </span>
            <Input
              id="p-amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              aria-invalid={tooMuch || undefined}
              className="h-10 pl-7 font-medium tabular-nums"
            />
          </div>
          {c && left > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {nextLine ? (
                <Quick onClick={() => pickAmount(nextLine.amount - nextLine.paid)}>
                  {nextLine.label}: {peso(nextLine.amount - nextLine.paid)}
                </Quick>
              ) : null}
              {lateTotal > 0 && lateTotal !== (nextLine ? nextLine.amount - nextLine.paid : 0) ? (
                <Quick onClick={() => pickAmount(lateTotal)}>All late: {peso(lateTotal)}</Quick>
              ) : null}
              <Quick onClick={() => pickAmount(left)}>Everything: {peso(left)}</Quick>
            </div>
          ) : null}
          {tooMuch ? <p className="text-[0.75rem] text-cherry">That&apos;s more than the {peso(left)} left.</p> : null}
        </Field>

        {covers.length ? (
          <div className="rounded-md bg-muted/60 px-4 py-3 text-[0.8125rem]">
            <p className="font-medium text-ink">This covers</p>
            <ul className="mt-1.5 space-y-1">
              {covers.map(({ line, gained }) => (
                <li key={line.number} className="flex justify-between gap-3">
                  <span className="text-ink">
                    {line.label} <span className="text-grey">· due {formatDay(line.dueOn)}</span>
                  </span>
                  <span className="text-ink tabular-nums">
                    {gained < line.amount ? `${peso(gained)} of ${peso(line.amount)}` : peso(gained)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Paid on" htmlFor="p-date">
            <Input id="p-date" type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} className="h-9" />
          </Field>
          <Field label="Official receipt no." htmlFor="p-receipt">
            <Input
              id="p-receipt"
              value={receiptNo}
              onChange={(e) => setReceiptNo(e.target.value)}
              placeholder="e.g. OR-0001"
              required
              className="h-9 font-mono"
            />
          </Field>
        </div>

        <div className="space-y-1.5">
          <p className="text-[0.8125rem] font-medium text-ink">How it was paid</p>
          <div role="group" aria-label="How it was paid" className="flex flex-wrap gap-1.5">
            {PAYMENT_METHODS.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={method === m}
                onClick={() => setMethod(m)}
                className={cn(
                  "h-8 rounded-md border px-3 text-[0.8125rem] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  method === m ? "border-ink bg-ink text-white" : "border-border/80 text-ink hover:bg-muted/50",
                )}
              >
                {PAYMENT_METHOD_LABEL[m]}
              </button>
            ))}
          </div>
        </div>

        {method !== "CASH" ? (
          <Field label={method === "CHECK" ? "Check number and bank" : "Reference number"} htmlFor="p-ref">
            <Input id="p-ref" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} required className="h-9 font-mono" />
          </Field>
        ) : null}

        <Field label="Proof of payment, optional: deposit slip, GCash screenshot or PDF" htmlFor="p-proof">
          <ProofPicker id="p-proof" onChange={setProofId} onBusy={setUploading} />
        </Field>

        <Field label="Notes" htmlFor="p-notes">
          <Textarea id="p-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>

        {canVerify ? (
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={verifyNow} onChange={(e) => setVerifyNow(e.target.checked)} className="mt-0.5 size-4 accent-ink" />
            <span className="text-[0.8125rem] text-ink">
              I&apos;ve checked the money arrived: verify it now
              <span className="block text-grey">
                Leave it for someone else to check if you can. Two people catch more mistakes than one.
              </span>
            </span>
          </label>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-3 px-6 py-6">
        <Button type="submit" size="lg" className="h-10 px-5" disabled={pending || uploading || !c || !amountN || tooMuch || !receiptNo.trim()}>
          {pending ? "Saving…" : uploading ? "Uploading the file…" : verifyNow ? "Record and verify" : "Record payment"}
        </Button>
        {error ? (
          <p role="alert" className="text-[0.8125rem] text-cherry">
            {error}
          </p>
        ) : null}
      </div>
    </form>
  );
}

function Quick({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-7 rounded-md border border-border/80 px-2.5 text-[0.75rem] text-ink tabular-nums transition-colors hover:bg-muted/60"
    >
      {children}
    </button>
  );
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      {children}
    </div>
  );
}
