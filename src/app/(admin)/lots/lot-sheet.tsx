"use client";

// One lot, opened from the map or the table: its price, papers, availability and history.
// Admins can edit; everyone else sees the same facts read-only.
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { STATUS_LABEL, StatusSwatch } from "@/components/lots/lot-status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime, formatNumber, formatPesoExact, formatPrice } from "@/lib/format";
import { areaToMilli, centavosToString, perSqmFromTotal, toCentavos, totalFromPerSqm } from "@/lib/money";
import type { LotEvent, LotRow } from "@/lib/queries/lots";
import { shortLotCode } from "@/data/projects";
import { cn } from "@/lib/utils";
import { type ActionResult, saveLotDetails, setLotHold } from "./actions";

export function LotSheet({
  lot,
  events,
  canManage,
  onClose,
}: {
  lot: LotRow | null;
  events: LotEvent[];
  canManage: boolean;
  onClose: () => void;
}) {
  // Focus the sheet's heading on open (not the first button), so screen readers start
  // at the lot's name and no focus ring flashes on a control.
  const heading = useRef<HTMLElement>(null);
  return (
    <Sheet open={lot !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        initialFocus={heading}
        className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[28rem]"
        // Light and unblurred, so the open lot stays visible on the map behind.
        overlayClassName="bg-black/5 supports-backdrop-filter:backdrop-blur-none"
      >
        {lot ? (
          // Keyed by lot, so switching lots starts a fresh form.
          <LotDetails key={lot.code} lot={lot} events={events} canManage={canManage} headingRef={heading} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function LotDetails({
  lot,
  events,
  canManage,
  headingRef,
}: {
  lot: LotRow;
  events: LotEvent[];
  canManage: boolean;
  headingRef: React.RefObject<HTMLElement | null>;
}) {
  const contracted = lot.status === "RESERVED" || lot.status === "SOLD";
  // Kept here, outside the form, so "Saved." stays after the form refreshes with the new values.
  const [saveResult, setSaveResult] = useState<ActionResult | null>(null);

  return (
    <>
      <header ref={headingRef} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Block {lot.block}</p>
        <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
          Lot {lot.code}
        </SheetTitle>
        <SheetDescription className="mt-2 flex items-center gap-2 text-[0.875rem] text-grey">
          <StatusSwatch status={lot.status} />
          <span className="text-ink">{STATUS_LABEL[lot.status]}</span>
          <span aria-hidden>·</span>
          <span className="tabular-nums">{formatNumber(lot.area)} sq.m.</span>
        </SheetDescription>
      </header>

      {canManage ? (
        <>
          {/* Keyed by the saved values, so the form shows fresh data after any change. */}
          <DetailsForm
            key={[lot.pricePerSqm, lot.titleNo, lot.taxDeclarationNo, lot.notes, lot.status].join("|")}
            lot={lot}
            priceLocked={contracted}
            result={saveResult}
            onResult={setSaveResult}
          />
          <Availability lot={lot} />
        </>
      ) : (
        <ReadOnly lot={lot} />
      )}

      <History events={events} />
    </>
  );
}

// ─────────────────────────── Price, papers, notes ───────────────────────────

type Basis = "perSqm" | "total";

function DetailsForm({
  lot,
  priceLocked,
  result,
  onResult: setResult,
}: {
  lot: LotRow;
  priceLocked: boolean;
  result: ActionResult | null;
  onResult: (r: ActionResult | null) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const [basis, setBasis] = useState<Basis>("perSqm");
  const [price, setPrice] = useState(trimZeros(lot.pricePerSqm));
  const [titleNo, setTitleNo] = useState(lot.titleNo ?? "");
  const [taxNo, setTaxNo] = useState(lot.taxDeclarationNo ?? "");
  const [notes, setNotes] = useState(lot.notes ?? "");

  // Switching between per sq.m. and total converts what's typed, so nothing is lost.
  function switchBasis(next: Basis) {
    if (next === basis) return;
    const typed = toCentavos(price);
    if (typed !== null) {
      const area = areaToMilli(lot.area);
      const converted = next === "total" ? totalFromPerSqm(typed, area) : perSqmFromTotal(typed, area);
      setPrice(trimZeros(centavosToString(converted)));
    }
    setBasis(next);
  }

  const typed = price.trim() ? toCentavos(price) : null;
  const priceInvalid = price.trim() !== "" && (typed === null || typed <= BigInt(0));
  const other =
    typed && typed > BigInt(0)
      ? basis === "perSqm"
        ? totalFromPerSqm(typed, areaToMilli(lot.area))
        : perSqmFromTotal(typed, areaToMilli(lot.area))
      : null;

  const savedPrice = basis === "perSqm" ? lot.pricePerSqm : lot.totalPrice;
  const dirty =
    !samePrice(price, savedPrice) ||
    titleNo.trim() !== (lot.titleNo ?? "") ||
    taxNo.trim() !== (lot.taxDeclarationNo ?? "") ||
    notes.trim() !== (lot.notes ?? "");

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (priceInvalid) return;
    setResult(null);
    start(async () => {
      const r = await saveLotDetails({ code: lot.code, basis, price, titleNo, taxDeclarationNo: taxNo, notes });
      setResult(r);
      if (r.ok) router.refresh();
    });
  }

  return (
    <form onSubmit={submit} className="space-y-6 border-b border-border/80 px-6 py-6">
      <fieldset disabled={priceLocked} aria-labelledby="lot-price-label" className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <p id="lot-price-label" className="text-[0.8125rem] font-medium text-ink">
            Price
          </p>
          <div role="group" aria-label="Enter the price" className="inline-flex rounded-md border border-border/80 bg-muted/50 p-0.5">
            {(["perSqm", "total"] as const).map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={basis === b}
                onClick={() => switchBasis(b)}
                className={cn(
                  "h-6 rounded-[5px] px-2 text-[0.75rem] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  basis === b ? "bg-card text-ink shadow-xs" : "text-grey hover:text-ink",
                )}
              >
                {b === "perSqm" ? "Per sq.m." : "Total"}
              </button>
            ))}
          </div>
        </div>
        <div className="relative">
          <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[0.875rem] text-grey">
            ₱
          </span>
          <Input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            placeholder={basis === "perSqm" ? "Price per square metre" : "Total price of the lot"}
            aria-label={basis === "perSqm" ? "Price per square metre, in pesos" : "Total price, in pesos"}
            aria-invalid={priceInvalid || undefined}
            className="h-10 pl-7 font-medium tabular-nums"
          />
        </div>
        <p className={cn("text-[0.8125rem] tabular-nums", priceInvalid ? "text-cherry" : "text-grey")}>
          {priceInvalid
            ? "Enter a number, like 3500 or 3,500.50."
            : other !== null
              ? basis === "perSqm"
                ? `${formatPesoExact(Number(centavosToString(other)))} for the whole lot (${formatNumber(lot.area)} sq.m.)`
                : `${formatPesoExact(Number(centavosToString(other)))} per sq.m.`
              : priceLocked
                ? ""
                : "Leave empty if the price isn't set yet."}
        </p>
        {priceLocked ? (
          <p className="text-[0.8125rem] text-grey">The price is fixed by this lot&apos;s contract.</p>
        ) : null}
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title no. (TCT)" htmlFor="lot-title">
          <Input id="lot-title" value={titleNo} onChange={(e) => setTitleNo(e.target.value)} className="h-9" />
        </Field>
        <Field label="Tax declaration no." htmlFor="lot-tax">
          <Input id="lot-tax" value={taxNo} onChange={(e) => setTaxNo(e.target.value)} className="h-9" />
        </Field>
      </div>

      <Field label="Notes" htmlFor="lot-notes">
        <Textarea id="lot-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={500} />
      </Field>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={!dirty || priceInvalid || pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Message result={result} />
      </div>
    </form>
  );
}

// ─────────────────────────── On hold / release ───────────────────────────

function Availability({ lot }: { lot: LotRow }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");

  function send(hold: boolean) {
    setResult(null);
    start(async () => {
      const r = await setLotHold({ code: lot.code, hold, reason: hold ? reason : "" });
      setResult(r);
      if (r.ok) {
        setAsking(false);
        setReason("");
        router.refresh();
      }
    });
  }

  return (
    <section className="space-y-3 border-b border-border/80 px-6 py-6">
      <h3 className="text-[0.8125rem] font-medium text-ink">Availability</h3>

      {lot.status === "RESERVED" || lot.status === "SOLD" ? (
        <>
          <p className="text-[0.8125rem] text-grey">
            {STATUS_LABEL[lot.status]} through a contract. Its status changes with the contract, not here.
          </p>
          {lot.contract ? (
            <Button variant="outline" nativeButton={false} render={<Link href={`/contracts/${lot.contract.id}`} />}>
              Open {lot.contract.contractNo}
              <ArrowUpRight />
            </Button>
          ) : null}
        </>
      ) : lot.status === "UNAVAILABLE" ? (
        <>
          <p className="text-[0.8125rem] text-grey">Agents can&apos;t offer this lot while it&apos;s on hold.</p>
          <Button variant="outline" onClick={() => send(false)} disabled={pending}>
            {pending ? "Releasing…" : "Release for sale"}
          </Button>
        </>
      ) : asking ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(true);
          }}
          className="space-y-3"
        >
          <Field label="Why is it on hold?" htmlFor="hold-reason">
            <Textarea
              id="hold-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="e.g. Owner's relative may buy it; waiting for an answer"
              autoFocus
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={reason.trim().length < 3 || pending}>
              {pending ? "Saving…" : "Put on hold"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setAsking(false)} disabled={pending}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="text-[0.8125rem] text-grey">Available for agents to offer.</p>
          <div className="flex flex-wrap gap-2">
            <Button nativeButton={false} render={<Link href={`/contracts/new?lot=${shortLotCode(lot.code)}`} />}>
              Reserve this lot
            </Button>
            <Button variant="outline" onClick={() => setAsking(true)}>
              Put on hold
            </Button>
          </div>
        </>
      )}
      <Message result={result} />
    </section>
  );
}

// ─────────────────────────── Read-only (agents) ───────────────────────────

function ReadOnly({ lot }: { lot: LotRow }) {
  const rows: [string, string][] = [
    ["Price per sq.m.", lot.pricePerSqm ? formatPrice(lot.pricePerSqm) : "Not set"],
    ["Total price", lot.totalPrice ? formatPrice(lot.totalPrice) : "Not set"],
    ["Title no.", lot.titleNo ?? "—"],
    ["Tax declaration no.", lot.taxDeclarationNo ?? "—"],
  ];
  return (
    <dl className="divide-y divide-border/70 border-b border-border/80 px-6 py-2 text-[0.875rem]">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 py-3">
          <dt className="text-grey">{k}</dt>
          <dd className="text-right text-ink tabular-nums">{v}</dd>
        </div>
      ))}
      {lot.notes ? <p className="py-3 text-grey">{lot.notes}</p> : null}
    </dl>
  );
}

// ─────────────────────────── History ───────────────────────────

function History({ events }: { events: LotEvent[] }) {
  return (
    <section className="px-6 py-6">
      <h3 className="text-[0.8125rem] font-medium text-ink">History</h3>
      {events.length === 0 ? (
        <p className="mt-3 text-[0.8125rem] text-grey">No changes yet.</p>
      ) : (
        <ol className="mt-4 space-y-4 border-l border-border pl-4">
          {events.map((e) => (
            <li key={e.id} className="relative text-[0.8125rem]">
              <span aria-hidden className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full border border-silver bg-card" />
              <p className="text-ink">{describe(e)}</p>
              <p className="mt-0.5 text-grey">
                {e.actor ?? "Someone"} · {formatDateTime(new Date(e.at))}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** One audit entry in plain words. */
function describe(e: LotEvent): string {
  const after = e.after ?? {};
  if (e.action === "lot.put_on_hold") return `Put on hold: ${String(after.reason ?? after.notes ?? "")}`;
  if (e.action === "lot.released") return "Released for sale";
  if (e.action === "lot.reserved") return `Reserved under ${String(after.contract ?? "a contract")}`;
  if (e.action === "lot.sold") return `Sold: the down payment on ${String(after.contract ?? "its contract")} is complete`;
  if (e.action === "lot.unsold") return `Back to reserved: a payment on ${String(after.contract ?? "its contract")} was voided`;
  if (e.action === "lot.contract_cancelled") return `${String(after.contract ?? "Contract")} cancelled; back on sale`;
  if (e.action !== "lot.updated") return e.action;

  const parts: string[] = [];
  if ("pricePerSqm" in after || "totalPrice" in after) {
    parts.push(
      after.totalPrice
        ? `Price set to ${formatPrice(String(after.totalPrice))} (${formatPrice(String(after.pricePerSqm))} per sq.m.)`
        : "Price cleared",
    );
  }
  if ("titleNo" in after) parts.push(after.titleNo ? `Title no. set to ${after.titleNo}` : "Title no. cleared");
  if ("taxDeclarationNo" in after)
    parts.push(after.taxDeclarationNo ? `Tax declaration no. set to ${after.taxDeclarationNo}` : "Tax declaration no. cleared");
  if ("notes" in after) parts.push(after.notes ? "Notes changed" : "Notes cleared");
  return parts.join(" · ") || "Details changed";
}

// ─────────────────────────── Small pieces ───────────────────────────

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

function Message({ result }: { result: ActionResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={cn("text-[0.8125rem]", result.ok ? "text-grey" : "text-cherry")}>
      {result.ok ? result.message : result.error}
    </p>
  );
}

/** "3500.00" → "3500", "3500.50" → "3500.50", null → "" (for inputs). */
function trimZeros(s: string | null): string {
  if (!s) return "";
  return s.endsWith(".00") ? s.slice(0, -3) : s;
}

function samePrice(typed: string, saved: string | null): boolean {
  const t = typed.trim() ? toCentavos(typed) : null;
  const s = saved ? toCentavos(saved) : null;
  return t === s || (t !== null && s !== null && t.toString() === s.toString());
}

