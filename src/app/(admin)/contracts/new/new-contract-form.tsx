"use client";

// The reservation form, with a live payment schedule beside it. The schedule comes from
// the same code the server uses to save it, so the preview is exactly what gets saved.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createContract } from "@/actions/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DEFAULT_TERMS } from "@/data/terms";
import { TAX_PARTIES, TAX_PARTY_LABEL, TAXES, type TaxParty } from "@/lib/contracts";
import { addDays, formatDay } from "@/lib/dates";
import { formatNumber, formatPesoExact } from "@/lib/format";
import { toCentavos } from "@/lib/money";
import { addMonths, buildSchedule, checkTerms } from "@/lib/schedule";
import { cn } from "@/lib/utils";

type LotChoice = { id: string; code: string; block: string | null; area: number; totalPrice: string | null };
type BuyerChoice = { id: string; fullName: string; phone: string | null };

const peso = (c: number) => formatPesoExact(c / 100);
const cents = (s: string) => {
  const c = toCentavos(s);
  return c === null ? null : Number(c);
};
const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export function NewContractForm({
  lots,
  buyers,
  agents,
  inquiry,
  startLotId,
  today,
}: {
  lots: LotChoice[];
  buyers: BuyerChoice[];
  agents: { id: string; name: string }[];
  inquiry: { id: string; clientName: string; phone: string | null; agentId: string; lotId: string | null } | null;
  startLotId?: string;
  today: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // ── Lot and people
  const [lotId, setLotId] = useState(startLotId ?? "");
  const lot = lots.find((l) => l.id === lotId);
  const [buyerMode, setBuyerMode] = useState<"new" | "existing">("new");
  const [buyerId, setBuyerId] = useState("");
  const [buyer, setBuyer] = useState({ fullName: inquiry?.clientName ?? "", phone: inquiry?.phone ?? "", email: "", address: "" });
  const [agentId, setAgentId] = useState(inquiry?.agentId ?? "");

  // ── Terms
  const [price, setPrice] = useState(lot?.totalPrice ? trim(Number(lot.totalPrice)) : "");
  const [reservationFee, setReservationFee] = useState(String(DEFAULT_TERMS.reservationFee));
  const [reservedOn, setReservedOn] = useState(today);
  const [holdsUntil, setHoldsUntil] = useState<string | null>(null); // null = follow the default
  const [dpMode, setDpMode] = useState<"percent" | "amount">("percent");
  const [dpValue, setDpValue] = useState(String(DEFAULT_TERMS.downPaymentPercent));
  const [rfInDp, setRfInDp] = useState(true);
  const [dpMonths, setDpMonths] = useState(String(DEFAULT_TERMS.downPaymentMonths));
  const [dpFirst, setDpFirst] = useState<string | null>(null);
  const [plan, setPlan] = useState<"monthly" | "full">(DEFAULT_TERMS.termMonths > 0 ? "monthly" : "full");
  const [termMonths, setTermMonths] = useState(String(DEFAULT_TERMS.termMonths || 36));
  const [interest, setInterest] = useState(String(DEFAULT_TERMS.interestRate));
  const [balanceFirst, setBalanceFirst] = useState<string | null>(null);
  const [penalty, setPenalty] = useState(String(DEFAULT_TERMS.penaltyRate));
  const [taxes, setTaxes] = useState<Record<(typeof TAXES)[number][0], TaxParty>>({
    cgtPaidBy: DEFAULT_TERMS.cgtPaidBy,
    dstPaidBy: DEFAULT_TERMS.dstPaidBy,
    transferTaxPaidBy: DEFAULT_TERMS.transferTaxPaidBy,
    registrationFeesPaidBy: DEFAULT_TERMS.registrationFeesPaidBy,
  });

  function pickLot(id: string) {
    setLotId(id);
    const next = lots.find((l) => l.id === id);
    if (next?.totalPrice) setPrice(trim(Number(next.totalPrice)));
  }

  // Dates follow the reservation day until someone sets them by hand.
  const months = Math.max(1, Math.floor(Number(dpMonths) || 1));
  const holds = holdsUntil ?? addDays(reservedOn, DEFAULT_TERMS.reservationDays);
  const dpFirstDue = dpFirst ?? addDays(reservedOn, DEFAULT_TERMS.reservationDays);
  const balanceFirstDue = balanceFirst ?? addMonths(dpFirstDue, months);

  // ── The schedule, live
  const priceC = cents(price);
  const rfC = cents(reservationFee || "0");
  const dpC =
    dpMode === "amount"
      ? cents(dpValue || "0")
      : priceC !== null && Number.isFinite(Number(dpValue))
        ? Math.round((priceC * Number(dpValue)) / 100)
        : null;
  const term = plan === "full" ? 0 : Math.floor(Number(termMonths) || 0);
  const terms =
    priceC !== null && rfC !== null && dpC !== null
      ? {
          price: priceC,
          reservationFee: rfC,
          reservationInDownPayment: rfInDp,
          downPayment: dpC,
          downPaymentMonths: months,
          termMonths: term,
          interestRate: Number(interest) || 0,
          reservedOn,
          downPaymentFirstDue: dpFirstDue,
          balanceFirstDue,
        }
      : null;
  const problem = !terms
    ? price.trim() === ""
      ? "Enter the price."
      : "Check the amounts: numbers only, like 20000 or 20,000.50."
    : plan === "monthly" && term < 1
      ? "Enter how many months for the balance."
      : checkTerms(terms);
  // Cheap to rebuild on every keystroke: a few hundred lines at most.
  const schedule = terms && !problem ? buildSchedule(terms) : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!terms || problem || !lot) return;
    setError(null);
    start(async () => {
      const r = await createContract({
        lotId,
        inquiryId: inquiry?.id,
        agentId,
        buyer: buyerMode === "existing" ? { id: buyerId, fullName: "", phone: "", email: "", address: "" } : buyer,
        price,
        reservationFee: reservationFee || "0",
        reservationInDownPayment: rfInDp,
        downPayment: (terms.downPayment / 100).toFixed(2),
        downPaymentMonths: months,
        termMonths: term,
        interestRate: interest,
        penaltyRate: penalty,
        reservedOn,
        reservationExpiresOn: holds,
        downPaymentFirstDue: dpFirstDue,
        balanceFirstDue,
        taxes,
      });
      if (!r.ok) return setError(r.error);
      router.push(`/contracts/${r.id}?new=1`);
    });
  }

  const buyerReady = buyerMode === "existing" ? Boolean(buyerId) : buyer.fullName.trim().length >= 2;
  const canSave = Boolean(lot) && buyerReady && !problem && !pending;

  return (
    <form onSubmit={submit} className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0 space-y-6">
        {/* Lot */}
        <Section title="Lot">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Field label="Lot to reserve" htmlFor="c-lot">
              <Select id="c-lot" value={lotId} onChange={(e) => pickLot(e.target.value)} required>
                <option value="" disabled>
                  Pick an available lot
                </option>
                {lots.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} · Block {l.block} · {formatNumber(l.area)} sq.m.
                  </option>
                ))}
              </Select>
            </Field>
            {lot ? (
              <p className="pb-2 text-[0.8125rem] text-grey">
                {lot.totalPrice ? `List price ${formatPesoExact(Number(lot.totalPrice))}` : "No list price set"}
              </p>
            ) : null}
          </div>
        </Section>

        {/* Buyer */}
        <Section
          title="Buyer"
          aside={
            buyers.length ? (
              <Toggle
                value={buyerMode}
                onChange={(v) => setBuyerMode(v as "new" | "existing")}
                options={[
                  ["new", "New buyer"],
                  ["existing", "Existing buyer"],
                ]}
              />
            ) : null
          }
        >
          {buyerMode === "existing" ? (
            <Field label="Buyer" htmlFor="c-buyer">
              <Select id="c-buyer" value={buyerId} onChange={(e) => setBuyerId(e.target.value)} required>
                <option value="" disabled>
                  Pick a buyer
                </option>
                {buyers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.fullName}
                    {b.phone ? ` · ${b.phone}` : ""}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="c-name">
                <Input
                  id="c-name"
                  value={buyer.fullName}
                  onChange={(e) => setBuyer({ ...buyer, fullName: e.target.value })}
                  required
                  className="h-9"
                />
              </Field>
              <Field label="Phone" htmlFor="c-phone">
                <Input
                  id="c-phone"
                  type="tel"
                  value={buyer.phone}
                  onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })}
                  className="h-9"
                />
              </Field>
              <Field label="Email" htmlFor="c-email">
                <Input
                  id="c-email"
                  type="email"
                  value={buyer.email}
                  onChange={(e) => setBuyer({ ...buyer, email: e.target.value })}
                  className="h-9"
                />
              </Field>
              <Field label="Address" htmlFor="c-address">
                <Input
                  id="c-address"
                  value={buyer.address}
                  onChange={(e) => setBuyer({ ...buyer, address: e.target.value })}
                  className="h-9"
                />
              </Field>
            </div>
          )}
          <Field label="Agent" htmlFor="c-agent">
            <Select id="c-agent" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              <option value="">No agent (direct sale, no commission)</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
        </Section>

        {/* Price and reservation */}
        <Section title="Price and reservation">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Price" htmlFor="c-price" note={lot?.totalPrice ? "Lower it here for a discount." : undefined}>
              <Money id="c-price" value={price} onChange={setPrice} />
            </Field>
            <Field label="Reservation fee" htmlFor="c-rf">
              <Money id="c-rf" value={reservationFee} onChange={setReservationFee} />
            </Field>
            <Field label="Reserved on" htmlFor="c-reserved">
              <Input id="c-reserved" type="date" value={reservedOn} onChange={(e) => setReservedOn(e.target.value)} className="h-9" />
            </Field>
            <Field label="Reservation holds until" htmlFor="c-holds" note="By then the down payment should start.">
              <Input id="c-holds" type="date" value={holds} onChange={(e) => setHoldsUntil(e.target.value)} className="h-9" />
            </Field>
          </div>
        </Section>

        {/* Down payment */}
        <Section
          title="Down payment"
          aside={
            <Toggle
              value={dpMode}
              onChange={(v) => {
                // Convert what's typed, so switching doesn't lose it.
                if (v === "amount" && dpC !== null) setDpValue(trim(dpC / 100));
                if (v === "percent" && dpC !== null && priceC) setDpValue(trim(Math.round((dpC / priceC) * 10000) / 100));
                setDpMode(v as "percent" | "amount");
              }}
              options={[
                ["percent", "%"],
                ["amount", "₱"],
              ]}
            />
          }
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={dpMode === "percent" ? "Down payment (% of price)" : "Down payment"}
              htmlFor="c-dp"
              note={dpC !== null && priceC ? (dpMode === "percent" ? peso(dpC) : `${trim(Math.round((dpC / priceC) * 10000) / 100)}% of the price`) : undefined}
            >
              {dpMode === "percent" ? (
                <Suffix id="c-dp" value={dpValue} onChange={setDpValue} suffix="%" />
              ) : (
                <Money id="c-dp" value={dpValue} onChange={setDpValue} />
              )}
            </Field>
            <Field label="Paid over" htmlFor="c-dpm" note={months === 1 ? "In one payment" : `${months} monthly payments`}>
              <Suffix id="c-dpm" value={dpMonths} onChange={setDpMonths} suffix="months" />
            </Field>
            <Field label="First due" htmlFor="c-dpf">
              <Input id="c-dpf" type="date" value={dpFirstDue} onChange={(e) => setDpFirst(e.target.value)} className="h-9" />
            </Field>
          </div>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" checked={rfInDp} onChange={(e) => setRfInDp(e.target.checked)} className="mt-0.5 size-4 accent-ink" />
            <span className="text-[0.8125rem] text-ink">
              The reservation fee counts as part of the down payment
              <span className="block text-grey">Untick if it&apos;s on top of the down payment. Either way it counts toward the price.</span>
            </span>
          </label>
        </Section>

        {/* Balance */}
        <Section
          title="Balance"
          aside={
            <Toggle
              value={plan}
              onChange={(v) => setPlan(v as "monthly" | "full")}
              options={[
                ["monthly", "Monthly"],
                ["full", "In one payment"],
              ]}
            />
          }
        >
          <div className="grid gap-4 sm:grid-cols-3">
            {plan === "monthly" ? (
              <>
                <Field label="Over" htmlFor="c-term">
                  <Suffix id="c-term" value={termMonths} onChange={setTermMonths} suffix="months" />
                </Field>
                <Field label="Interest" htmlFor="c-int" note="On the balance. 0 for none.">
                  <Suffix id="c-int" value={interest} onChange={setInterest} suffix="% a year" />
                </Field>
              </>
            ) : null}
            <Field label={plan === "monthly" ? "First month due" : "Due on"} htmlFor="c-bal">
              <Input id="c-bal" type="date" value={balanceFirstDue} onChange={(e) => setBalanceFirst(e.target.value)} className="h-9" />
            </Field>
          </div>
          <Field label="Late penalty" htmlFor="c-pen" note="Charged on late amounts, once payments are tracked (Step 8).">
            <Suffix id="c-pen" value={penalty} onChange={setPenalty} suffix="% a month" className="sm:max-w-[12rem]" />
          </Field>
        </Section>

        {/* Taxes */}
        <Section title="Taxes and fees at transfer">
          <ul className="divide-y divide-border/60">
            {TAXES.map(([key, label]) => (
              <li key={key} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span className="text-[0.875rem] text-ink">{label}</span>
                <Toggle
                  value={taxes[key]}
                  onChange={(v) => setTaxes({ ...taxes, [key]: v as TaxParty })}
                  options={TAX_PARTIES.map((p) => [p, TAX_PARTY_LABEL[p]])}
                />
              </li>
            ))}
          </ul>
        </Section>
      </div>

      {/* The live summary */}
      <aside className="space-y-4 xl:sticky xl:top-6">
        <section className="rounded-lg border border-border/80 bg-card">
          <div className="border-b border-border/80 px-6 py-5">
            <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Payment schedule</p>
            <p className="mt-1.5 text-[1.5rem] font-semibold tracking-[-0.02em] text-ink tabular-nums">
              {schedule ? peso(schedule.total) : "—"}
            </p>
            <p className="text-[0.8125rem] text-grey">
              {schedule
                ? `${schedule.lines.length} payments${schedule.interest ? `, including ${peso(schedule.interest)} interest` : ""}`
                : (problem ?? "")}
            </p>
          </div>
          {schedule ? (
            <>
              <dl className="space-y-1.5 border-b border-border/80 px-6 py-4 text-[0.8125rem]">
                <Row label="Price" value={peso(terms!.price)} />
                <Row label="Reservation fee" value={peso(terms!.reservationFee)} />
                <Row
                  label={rfInDp ? "Rest of the down payment" : "Down payment"}
                  value={peso(rfInDp ? terms!.downPayment - terms!.reservationFee : terms!.downPayment)}
                />
                <Row label="Balance" value={peso(schedule.financed)} />
                {schedule.monthly ? <Row label="Monthly" value={peso(schedule.monthly)} strong /> : null}
              </dl>
              <ScheduleList lines={schedule.lines} />
            </>
          ) : null}
        </section>

        <div className="space-y-2">
          <Button type="submit" size="lg" className="h-11 w-full" disabled={!canSave}>
            {pending ? "Reserving…" : lot ? `Reserve Lot ${lot.code}` : "Reserve lot"}
          </Button>
          {error ? (
            <p role="alert" className="text-[0.8125rem] text-cherry">
              {error}
            </p>
          ) : !lot ? (
            <p className="text-[0.8125rem] text-grey">Pick a lot.</p>
          ) : !buyerReady ? (
            <p className="text-[0.8125rem] text-grey">Add the buyer.</p>
          ) : problem ? (
            <p className="text-[0.8125rem] text-cherry">{problem}</p>
          ) : (
            <p className="text-[0.8125rem] text-grey">The lot becomes Reserved. You can cancel later if the sale falls through.</p>
          )}
        </div>
      </aside>
    </form>
  );
}

function ScheduleList({ lines }: { lines: ReturnType<typeof buildSchedule>["lines"] }) {
  const [all, setAll] = useState(false);
  const shown = all || lines.length <= 8 ? lines : [...lines.slice(0, 6), ...lines.slice(-1)];
  return (
    <div className="px-6 py-4">
      <ol className="space-y-2 text-[0.8125rem]">
        {shown.map((l, i) => (
          <li key={l.number}>
            {!all && lines.length > 8 && i === 6 ? (
              <button
                type="button"
                onClick={() => setAll(true)}
                className="mb-2 w-full rounded-md border border-dashed border-border py-1.5 text-grey hover:text-ink"
              >
                Show all {lines.length} payments
              </button>
            ) : null}
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0">
                <span className="text-ink">{l.label}</span>
                <span className="ml-2 text-grey">{formatDay(l.dueOn)}</span>
              </span>
              <span className="shrink-0 text-ink tabular-nums">{peso(l.amount)}</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ─────────────────────────── Form pieces ───────────────────────────

function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-lg border border-border/80 bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[0.875rem] font-semibold text-ink">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Field({
  label,
  htmlFor,
  note,
  children,
}: {
  label: string;
  htmlFor: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      {children}
      {note ? <p className="text-[0.75rem] text-grey tabular-nums">{note}</p> : null}
    </div>
  );
}

function Select(props: React.ComponentProps<"select">) {
  return (
    <select
      {...props}
      className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
    />
  );
}

function Money({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="relative">
      <span aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[0.875rem] text-grey">
        ₱
      </span>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" className="h-9 pl-7 tabular-nums" />
    </div>
  );
}

function Suffix({
  id,
  value,
  onChange,
  suffix,
  className,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  suffix: string;
  className?: string;
}) {
  return (
    <div className={cn("relative", className)}>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" className="h-9 pr-24 tabular-nums" />
      <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[0.8125rem] text-grey">
        {suffix}
      </span>
    </div>
  );
}

function Toggle({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (v: string) => void;
  options: readonly (readonly [string, string])[];
}) {
  return (
    <div role="group" className="inline-flex rounded-md border border-border/80 bg-muted/50 p-0.5">
      {options.map(([v, label]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => onChange(v)}
          className={cn(
            "h-7 rounded-[5px] px-2.5 text-[0.75rem] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === v ? "bg-card text-ink shadow-xs" : "text-grey hover:text-ink",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-grey">{label}</dt>
      <dd className={cn("text-ink tabular-nums", strong && "font-semibold")}>{value}</dd>
    </div>
  );
}
