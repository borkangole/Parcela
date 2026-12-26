"use client";

// On the agent's phone: report a reservation they collected in the field, and see what the
// office did with their reports. The lot is held the moment it's reported. From 9 PM on, a
// report counts for the next day.
import { CalendarClock, Check, Clock3, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { reportReservation } from "@/actions/reservations";
import { Field, Money, Picks, Select } from "@/components/forms/fields";
import { LotMapToggle } from "@/components/inquiries/lot-map-picker";
import { ProofLink, ProofPicker } from "@/components/payments/proof-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { CUTOFF_HOUR, CUTOFF_LABEL } from "@/data/terms";
import { formatDay } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { PAYMENT_METHOD_LABEL, PAYMENT_METHODS, type PaymentMethod } from "@/lib/payments";
import type { LotOption } from "@/lib/queries/inquiries";
import type { ReportRow } from "@/lib/queries/reservations";
import { cn } from "@/lib/utils";

type OpenInquiry = { id: string; clientName: string; phone: string | null; lotId: string | null };

/** After the cut-off a report counts for tomorrow. Shown as a hint; the server decides. */
function pastCutoff() {
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Manila", hour: "numeric", hourCycle: "h23" }));
  return h >= CUTOFF_HOUR;
}

export function ReportReservation({
  lots,
  inquiries,
  reports,
  feeBySite,
  startInquiryId,
  startLotId,
}: {
  lots: LotOption[];
  inquiries: OpenInquiry[];
  reports: ReportRow[];
  /** The standard reservation fee (pesos) of each subdivision, by slug. */
  feeBySite: Record<string, number>;
  /** Open the form for this inquiry on arrival (/agent?reserve=…). */
  startInquiryId?: string;
  /** Open the form for this lot on arrival, tapped on the map (/agent?reserveLot=…). */
  startLotId?: string;
}) {
  const [open, setOpen] = useState(Boolean(startInquiryId || startLotId));
  const [done, setDone] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <Button
        variant="outline"
        size="lg"
        className="h-12 w-full text-[0.9375rem]"
        onClick={() => {
          setDone(null);
          setOpen(true);
        }}
      >
        <CalendarClock />
        Report a reservation
      </Button>
      {done ? (
        <p role="status" className="rounded-md bg-muted/60 px-3 py-2 text-[0.8125rem] text-ink">
          {done}
        </p>
      ) : null}
      <MyReports reports={reports} />

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
          className="max-h-[92dvh] gap-0 overflow-y-auto rounded-t-2xl p-0"
        >
          <ReportForm
            key={startInquiryId ?? startLotId ?? "new"}
            lots={lots}
            inquiries={inquiries}
            feeBySite={feeBySite}
            startInquiryId={startInquiryId}
            startLotId={startLotId}
            onDone={(message) => {
              setDone(message);
              setOpen(false);
              if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
            }}
          />
        </SheetContent>
      </Sheet>
    </div>
  );
}

function ReportForm({
  lots,
  inquiries,
  feeBySite,
  startInquiryId,
  startLotId,
  onDone,
}: {
  lots: LotOption[];
  inquiries: OpenInquiry[];
  feeBySite: Record<string, number>;
  startInquiryId?: string;
  startLotId?: string;
  onDone: (message: string) => void;
}) {
  const router = useRouter();
  const heading = useRef<HTMLElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const available = lots.filter((l) => l.status === "AVAILABLE");
  const fromInquiry = inquiries.find((i) => i.id === startInquiryId);
  const startLot = available.find((l) => l.id === (startLotId ?? fromInquiry?.lotId));
  const codeOf = (id: string | null) => lots.find((l) => l.id === id)?.code;
  // The inquiry's lot is picked for them. If someone else got it first, say so instead of
  // leaving another lot picked without the agent noticing.
  const takenNote = (inq: OpenInquiry) =>
    `Lot ${codeOf(inq.lotId)}, the one ${inq.clientName.split(" ")[0]} was interested in, isn't available any more. Pick another lot.`;

  const [inquiryId, setInquiryId] = useState(fromInquiry?.id ?? "");
  const [lotId, setLotId] = useState(startLot?.id ?? "");
  const [lotNote, setLotNote] = useState<string | null>(
    fromInquiry?.lotId && !startLot && codeOf(fromInquiry.lotId) ? takenNote(fromInquiry) : null,
  );
  const [buyerName, setBuyerName] = useState(fromInquiry?.clientName ?? "");
  const [buyerPhone, setBuyerPhone] = useState(fromInquiry?.phone ?? "");
  const lot = available.find((l) => l.id === lotId);
  const [amount, setAmount] = useState(String(feeBySite[startLot?.site ?? available[0]?.site ?? ""] ?? 10000));
  const [method, setMethod] = useState<PaymentMethod>("CASH");
  const [referenceNo, setReferenceNo] = useState("");
  const [receiptNo, setReceiptNo] = useState("");
  const [notes, setNotes] = useState("");
  const [proofId, setProofId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const late = pastCutoff();

  function pickInquiry(id: string) {
    setInquiryId(id);
    const inq = inquiries.find((i) => i.id === id);
    if (!inq) return;
    setBuyerName(inq.clientName);
    setBuyerPhone(inq.phone ?? "");
    if (!inq.lotId || !codeOf(inq.lotId)) return setLotNote(null); // no lot noted: keep the one picked
    const l = available.find((x) => x.id === inq.lotId);
    if (l) return pickLot(l.id);
    setLotId("");
    setLotNote(takenNote(inq));
  }
  function pickLot(id: string) {
    setLotId(id);
    setLotNote(null);
    const l = available.find((x) => x.id === id);
    if (l && feeBySite[l.site]) setAmount(String(feeBySite[l.site]));
  }

  const ready = Boolean(lot) && buyerName.trim().length >= 2 && receiptNo.trim() && amount.trim() && (method === "CASH" || referenceNo.trim());

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await reportReservation({
            lotId,
            inquiryId: inquiryId || undefined,
            buyerName,
            buyerPhone,
            receiptNo,
            amount,
            method,
            referenceNo,
            notes,
            proofId: proofId ?? undefined,
          });
          if (!r.ok) return setError(r.error);
          router.refresh();
          onDone(r.message);
        });
      }}
    >
      <header ref={heading} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Report a reservation</p>
        <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          You collected the fee
        </SheetTitle>
        <SheetDescription className="mt-2 text-[0.875rem] text-grey">
          The lot is held for your buyer as soon as you send this. The office confirms it.
        </SheetDescription>
        {late ? (
          <p className="mt-3 flex items-start gap-2 rounded-md bg-muted/70 px-3 py-2 text-[0.8125rem] text-ink">
            <Clock3 className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            It&apos;s past {CUTOFF_LABEL}, so this counts for tomorrow. The lot is still held right away.
          </p>
        ) : null}
      </header>

      <div className="space-y-5 px-6 py-6">
        {inquiries.length ? (
          <Field label="From an inquiry" htmlFor="r-inq">
            <Select id="r-inq" value={inquiryId} onChange={(e) => pickInquiry(e.target.value)}>
              <option value="">Not from an inquiry</option>
              {inquiries.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.clientName}
                  {codeOf(i.lotId) ? ` · Lot ${codeOf(i.lotId)}` : ""}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        <Field label="Lot" htmlFor="r-lot">
          <Select id="r-lot" value={lotId} onChange={(e) => pickLot(e.target.value)} required>
            <option value="" disabled>
              Pick an available lot
            </option>
            {[...new Set(available.map((l) => l.project))].map((name) => (
              <optgroup key={name} label={name}>
                {available
                  .filter((l) => l.project === name)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code}
                      {l.block ? ` · Block ${l.block}` : ""}
                    </option>
                  ))}
              </optgroup>
            ))}
          </Select>
          {lotNote ? <p className="text-[0.8125rem] text-cherry">{lotNote}</p> : null}
          <LotMapToggle
            // Opens by itself when no lot is picked yet.
            defaultOpen={!lotId}
            lots={lots}
            value={lotId}
            onPick={pickLot}
            canPick={(l) => l.status === "AVAILABLE"}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Buyer's full name" htmlFor="r-name">
            <Input id="r-name" value={buyerName} onChange={(e) => setBuyerName(e.target.value)} required className="h-9" />
          </Field>
          <Field label="Phone" htmlFor="r-phone">
            <Input id="r-phone" type="tel" value={buyerPhone} onChange={(e) => setBuyerPhone(e.target.value)} className="h-9" />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount collected" htmlFor="r-amount">
            <Money id="r-amount" value={amount} onChange={setAmount} />
          </Field>
          <Field label="Official receipt no." htmlFor="r-receipt">
            <Input id="r-receipt" value={receiptNo} onChange={(e) => setReceiptNo(e.target.value)} required className="h-9 font-mono" />
          </Field>
        </div>

        <Field label="How it was paid" htmlFor="r-method">
          <Picks
            label="How it was paid"
            options={PAYMENT_METHODS.map((m) => [m, PAYMENT_METHOD_LABEL[m]] as const)}
            value={method}
            onPick={setMethod}
          />
        </Field>
        {method !== "CASH" ? (
          <Field label="Reference no." htmlFor="r-ref">
            <Input id="r-ref" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} required className="h-9 font-mono" />
          </Field>
        ) : null}

        <Field label="Proof of payment" htmlFor="r-proof" note="A photo of the receipt or deposit slip, or the GCash screenshot.">
          <ProofPicker id="r-proof" onChange={setProofId} onBusy={setUploading} />
        </Field>

        <Field label="Notes for the office" htmlFor="r-notes">
          <Textarea id="r-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
      </div>

      <div className="space-y-2 border-t border-border/80 px-6 py-5">
        <Button type="submit" size="lg" className="h-12 w-full text-[0.9375rem]" disabled={pending || uploading || !ready}>
          {pending ? "Sending…" : uploading ? "Uploading the file…" : lot ? `Hold Lot ${lot.code} and report it` : "Hold the lot and report it"}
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

const STATE = {
  PENDING: { label: "Waiting for the office", icon: Clock3, tone: "bg-muted text-ink" },
  CONFIRMED: { label: "Confirmed", icon: Check, tone: "bg-ink text-white" },
  REJECTED: { label: "Rejected", icon: X, tone: "bg-cherry text-white" },
} as const;

function MyReports({ reports }: { reports: ReportRow[] }) {
  if (reports.length === 0) return null;
  return (
    <section aria-labelledby="my-reports" className="rounded-lg border border-border/80 bg-card">
      <h2 id="my-reports" className="px-4 pt-4 font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
        My reported reservations
      </h2>
      <ul className="mt-2 divide-y divide-border/60 border-t border-border/80">
        {reports.map((r) => {
          const s = STATE[r.status];
          return (
            <li key={r.id} className="px-4 py-3 text-[0.8125rem]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">
                    Lot {r.lotCode} · {r.buyerName}
                  </p>
                  <p className="truncate text-[0.75rem] text-grey">
                    {formatPesoExact(r.amount / 100)} · receipt {r.receiptNo} · {formatDay(r.countsOn)}
                  </p>
                  {r.proofId ? <ProofLink proofId={r.proofId} className="text-[0.75rem]" /> : null}
                </div>
                <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium", s.tone)}>
                  <s.icon className="size-3" aria-hidden />
                  {r.status === "CONFIRMED" && r.contractNo ? `Confirmed · ${r.contractNo}` : s.label}
                </span>
              </div>
              {r.status === "REJECTED" && r.rejectReason ? (
                <p className="mt-1.5 text-[0.75rem] text-ink">Office: “{r.rejectReason}”</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
