"use client";

// The reservation form, with a live payment schedule beside it. The schedule comes from
// the same code the server uses to save it, so the preview is exactly what gets saved.
import { Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createContract } from "@/actions/contracts";
import {
  type BuyerChoice,
  type BuyerEntry,
  BuyerEntryFields,
  buyerPayload,
  buyerReady as isReady,
  emptyBuyer,
} from "@/components/contracts/buyer-entry";
import { Button } from "@/components/ui/button";
import {
  Field,
  Money,
  Picks,
  Section,
  Select,
  Suffix,
  Toggle,
} from "@/components/forms/fields";
import { Input } from "@/components/ui/input";
import {
  DOWN_PAYMENT_MONTH_CHOICES,
  MAX_RESERVATION_DAYS,
  RESERVATION_DAY_CHOICES,
} from "@/data/terms";
import type { ContractDefaults } from "@/lib/contract-defaults";
import {
  TAX_PARTIES,
  TAX_PARTY_LABEL,
  TAXES,
  type TaxParty,
} from "@/lib/contracts";
import { addDays, formatDay } from "@/lib/dates";
import { formatNumber, formatPesoExact } from "@/lib/format";
import { toCentavos } from "@/lib/money";
import { addMonths, buildSchedule, checkTerms } from "@/lib/schedule";
import { cn } from "@/lib/utils";

type LotChoice = {
  id: string;
  code: string;
  block: string | null;
  area: number;
  totalPrice: string | null;
  /** Which subdivision: its slug and name. */
  site: string;
  siteName: string;
};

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
  defaults: defaultsBySite,
}: {
  lots: LotChoice[];
  buyers: BuyerChoice[];
  /** Active agents, with the subdivisions (slugs) each works in. */
  agents: {
    id: string;
    name: string;
    role: "SELLING" | "LEAD";
    sites: string[];
  }[];
  inquiry: {
    id: string;
    clientName: string;
    phone: string | null;
    agentId: string;
    lotId: string | null;
  } | null;
  startLotId?: string;
  today: string;
  /** Each subdivision's standard terms from the Settings page, by its slug. */
  defaults: Record<string, ContractDefaults>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // ── Lot and people
  const [lotId, setLotId] = useState(startLotId ?? "");
  const lot = lots.find((l) => l.id === lotId);
  // The terms start from the lot's subdivision's standard terms.
  const [termsFor, setTermsFor] = useState(lot?.site ?? lots[0]?.site ?? "");
  const defaults = defaultsBySite[termsFor] ?? Object.values(defaultsBySite)[0];
  const [buyerMode, setBuyerMode] = useState<"new" | "existing">("new");
  const [buyerId, setBuyerId] = useState("");
  const [buyer, setBuyer] = useState({
    fullName: inquiry?.clientName ?? "",
    phone: inquiry?.phone ?? "",
    email: "",
    address: "",
  });
  // Anyone else named on the contract (a spouse, a sibling): up to 3 more.
  const [others, setOthers] = useState<BuyerEntry[]>([]);
  const [agentId, setAgentId] = useState(inquiry?.agentId ?? "");

  // ── Terms
  const [price, setPrice] = useState(
    lot?.totalPrice ? trim(Number(lot.totalPrice)) : "",
  );
  // A cash buyer pays everything at once, after the reservation, and gets a discount.
  const [pay, setPay] = useState<"installment" | "cash">("installment");
  const [discount, setDiscount] = useState(
    String(defaults.cashDiscountPercent),
  );
  const [reservationFee, setReservationFee] = useState(
    String(defaults.reservationFee),
  );
  const [reservedOn, setReservedOn] = useState(today);
  const [holdsUntil, setHoldsUntil] = useState<string | null>(null); // null = follow the default
  const [dpMode, setDpMode] = useState<"percent" | "amount">("percent");
  const [dpValue, setDpValue] = useState(String(defaults.downPaymentPercent));
  const [rfInDp, setRfInDp] = useState(defaults.reservationInDownPayment);
  const [dpMonths, setDpMonths] = useState(String(defaults.downPaymentMonths));
  const [dpFirst, setDpFirst] = useState<string | null>(null);
  const [plan, setPlan] = useState<"monthly" | "full">(
    defaults.termMonths > 0 ? "monthly" : "full",
  );
  const [termMonths, setTermMonths] = useState(
    String(defaults.termMonths || 36),
  );
  const [interest, setInterest] = useState(String(defaults.interestRate));
  const [balanceFirst, setBalanceFirst] = useState<string | null>(null);
  const [penalty, setPenalty] = useState(String(defaults.penaltyRate));
  const [taxes, setTaxes] = useState<
    Record<(typeof TAXES)[number][0], TaxParty>
  >({
    cgtPaidBy: defaults.cgtPaidBy,
    dstPaidBy: defaults.dstPaidBy,
    transferTaxPaidBy: defaults.transferTaxPaidBy,
    registrationFeesPaidBy: defaults.registrationFeesPaidBy,
  });

  function pickLot(id: string) {
    setLotId(id);
    const next = lots.find((l) => l.id === id);
    // An agent who doesn't work in that subdivision can't sell this lot.
    if (
      next &&
      agentId &&
      !agents.find((a) => a.id === agentId)?.sites.includes(next.site)
    )
      setAgentId("");
    if (next?.totalPrice) setPrice(trim(Number(next.totalPrice)));
    // A lot in another subdivision brings that subdivision's standard terms.
    const d = next ? defaultsBySite[next.site] : undefined;
    if (next && d && next.site !== termsFor) {
      setTermsFor(next.site);
      setReservationFee(String(d.reservationFee));
      setDiscount(String(d.cashDiscountPercent));
      setDpMode("percent");
      setDpValue(String(d.downPaymentPercent));
      setRfInDp(d.reservationInDownPayment);
      setDpMonths(String(d.downPaymentMonths));
      setPlan(d.termMonths > 0 ? "monthly" : "full");
      setTermMonths(String(d.termMonths || 36));
      setInterest(String(d.interestRate));
      setPenalty(String(d.penaltyRate));
      setTaxes({
        cgtPaidBy: d.cgtPaidBy,
        dstPaidBy: d.dstPaidBy,
        transferTaxPaidBy: d.transferTaxPaidBy,
        registrationFeesPaidBy: d.registrationFeesPaidBy,
      });
    }
  }

  // Dates follow the reservation day until someone sets them by hand.
  const months = Math.max(1, Math.floor(Number(dpMonths) || 1));
  const holds = holdsUntil ?? addDays(reservedOn, defaults.reservationDays);
  // The down payment falls due when the hold ends, unless set by hand.
  const dpFirstDue = dpFirst ?? holds;
  const cash = pay === "cash";
  // Installments: the balance starts the month after the down payment. Cash: all of it is
  // due when the hold ends.
  const balanceFirstDue =
    balanceFirst ?? (cash ? holds : addMonths(dpFirstDue, months));

  // ── The schedule, live
  const listC = cents(price);
  const pct = Number(discount);
  const discountOk = Number.isFinite(pct) && pct >= 0 && pct <= 50;
  const discountC =
    cash && listC !== null && discountOk ? Math.round((listC * pct) / 100) : 0;
  const priceC = listC === null ? null : listC - discountC;
  const rfC = cents(reservationFee || "0");
  const dpC =
    dpMode === "amount"
      ? cents(dpValue || "0")
      : priceC !== null && Number.isFinite(Number(dpValue))
        ? Math.round((priceC * Number(dpValue)) / 100)
        : null;
  const term = plan === "full" ? 0 : Math.floor(Number(termMonths) || 0);
  const terms =
    cash && priceC !== null && rfC !== null
      ? {
          // The reservation fee, then the rest in one payment.
          price: priceC,
          reservationFee: rfC,
          reservationInDownPayment: true,
          downPayment: rfC,
          downPaymentMonths: 1,
          termMonths: 0,
          interestRate: 0,
          reservedOn,
          downPaymentFirstDue: balanceFirstDue,
          balanceFirstDue,
        }
      : priceC !== null && rfC !== null && dpC !== null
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
    : cash && !discountOk
      ? "The cash discount can be 0 to 50%."
      : !cash && plan === "monthly" && term < 1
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
        buyer:
          buyerMode === "existing"
            ? { id: buyerId, fullName: "", phone: "", email: "", address: "" }
            : buyer,
        coBuyers: others.map(buyerPayload),
        price: (terms.price / 100).toFixed(2),
        cashDiscount: (discountC / 100).toFixed(2),
        reservationFee: reservationFee || "0",
        reservationInDownPayment: terms.reservationInDownPayment,
        downPayment: (terms.downPayment / 100).toFixed(2),
        downPaymentMonths: terms.downPaymentMonths,
        termMonths: terms.termMonths,
        interestRate: String(terms.interestRate),
        penaltyRate: penalty,
        reservedOn,
        reservationExpiresOn: holds,
        downPaymentFirstDue: terms.downPaymentFirstDue,
        balanceFirstDue,
        taxes,
      });
      if (!r.ok) return setError(r.error);
      router.push(`/contracts/${r.id}?new=1`);
    });
  }

  const buyerReady =
    (buyerMode === "existing"
      ? Boolean(buyerId)
      : buyer.fullName.trim().length >= 2) && others.every(isReady);
  // Buyers already named, so the lists don't offer them twice.
  const taken = [
    buyerMode === "existing" ? buyerId : "",
    ...others.map((o) => (o.mode === "existing" ? o.id : "")),
  ].filter(Boolean);
  const canSave = Boolean(lot) && buyerReady && !problem && !pending;

  return (
    <form
      onSubmit={submit}
      className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_26rem]"
    >
      <div className="min-w-0 space-y-6">
        {/* Lot */}
        <Section title="Lot">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Field label="Lot to reserve" htmlFor="c-lot">
              <Select
                id="c-lot"
                value={lotId}
                onChange={(e) => pickLot(e.target.value)}
                required
              >
                <option value="" disabled>
                  Pick an available lot
                </option>
                {[...new Set(lots.map((l) => l.siteName))].map((name) => (
                  <optgroup key={name} label={name}>
                    {lots
                      .filter((l) => l.siteName === name)
                      .map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.code} · Block {l.block} · {formatNumber(l.area)}{" "}
                          sq.m.
                        </option>
                      ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            {lot ? (
              <p className="pb-2 text-[0.8125rem] text-grey">
                {lot.totalPrice
                  ? `List price ${formatPesoExact(Number(lot.totalPrice))}`
                  : "No list price set"}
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
              <Select
                id="c-buyer"
                value={buyerId}
                onChange={(e) => setBuyerId(e.target.value)}
                required
              >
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
                  onChange={(e) =>
                    setBuyer({ ...buyer, fullName: e.target.value })
                  }
                  required
                  className="h-9"
                />
              </Field>
              <Field label="Phone" htmlFor="c-phone">
                <Input
                  id="c-phone"
                  type="tel"
                  value={buyer.phone}
                  onChange={(e) =>
                    setBuyer({ ...buyer, phone: e.target.value })
                  }
                  className="h-9"
                />
              </Field>
              <Field label="Email" htmlFor="c-email">
                <Input
                  id="c-email"
                  type="email"
                  value={buyer.email}
                  onChange={(e) =>
                    setBuyer({ ...buyer, email: e.target.value })
                  }
                  className="h-9"
                />
              </Field>
              <Field label="Address" htmlFor="c-address">
                <Input
                  id="c-address"
                  value={buyer.address}
                  onChange={(e) =>
                    setBuyer({ ...buyer, address: e.target.value })
                  }
                  className="h-9"
                />
              </Field>
            </div>
          )}
          {others.map((o, i) => (
            <div key={i} className="space-y-3 border-t border-border/70 pt-4">
              <div className="flex items-center justify-between">
                <p className="text-[0.8125rem] font-medium text-ink">
                  Buyer {i + 2}
                </p>
                <button
                  type="button"
                  onClick={() => setOthers(others.filter((_, j) => j !== i))}
                  className="inline-flex items-center gap-1 text-[0.8125rem] text-grey transition-colors hover:text-ink"
                >
                  <X className="size-3.5" aria-hidden />
                  Remove
                </button>
              </div>
              <BuyerEntryFields
                entry={o}
                onChange={(next) =>
                  setOthers(others.map((x, j) => (j === i ? next : x)))
                }
                buyers={buyers}
                taken={taken}
                idPrefix={`c-co${i}`}
                label={`Buyer ${i + 2}`}
              />
            </div>
          ))}
          {others.length < 3 ? (
            <button
              type="button"
              onClick={() => setOthers([...others, emptyBuyer()])}
              className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-ink underline-offset-4 hover:underline"
            >
              <Plus className="size-3.5" aria-hidden />
              Add another buyer
            </button>
          ) : null}
          <Field label="Agent" htmlFor="c-agent">
            <Select
              id="c-agent"
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
            >
              <option value="">No agent (direct sale, no commission)</option>
              {agents
                .filter((a) => !lot || a.sites.includes(lot.site))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.role === "LEAD" ? " (lead agent)" : ""}
                  </option>
                ))}
            </Select>
          </Field>
        </Section>

        {/* Price and reservation */}
        <Section
          title="Price and reservation"
          aside={
            <Toggle
              value={pay}
              onChange={(v) => setPay(v as "installment" | "cash")}
              options={[
                ["installment", "Installment"],
                ["cash", "Cash buyer"],
              ]}
            />
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={cash ? "List price" : "Price"}
              htmlFor="c-price"
              note={
                lot?.totalPrice
                  ? "Lower it here for a special price."
                  : undefined
              }
            >
              <Money id="c-price" value={price} onChange={setPrice} />
            </Field>
            {cash ? (
              <Field
                label="Cash discount"
                htmlFor="c-cash"
                note={
                  discountC > 0 && priceC !== null
                    ? `${peso(discountC)} off: the buyer pays ${peso(priceC)}`
                    : "Pays it all at once."
                }
              >
                <Suffix
                  id="c-cash"
                  value={discount}
                  onChange={setDiscount}
                  suffix="% off"
                />
              </Field>
            ) : null}
            <Field label="Reservation fee" htmlFor="c-rf">
              <Money
                id="c-rf"
                value={reservationFee}
                onChange={setReservationFee}
              />
            </Field>
            <Field label="Reserved on" htmlFor="c-reserved">
              <Input
                id="c-reserved"
                type="date"
                value={reservedOn}
                onChange={(e) => setReservedOn(e.target.value)}
                className="h-9"
              />
            </Field>
            <Field
              label="Reservation holds until"
              htmlFor="c-holds"
              note={`The ${cash ? "full payment" : "first down payment"} is due by then. ${MAX_RESERVATION_DAYS} days at most.`}
            >
              <Input
                id="c-holds"
                type="date"
                value={holds}
                min={reservedOn}
                max={addDays(reservedOn, MAX_RESERVATION_DAYS)}
                onChange={(e) => setHoldsUntil(e.target.value)}
                className="h-9"
              />
              <Picks
                label="Hold for"
                options={RESERVATION_DAY_CHOICES.map(
                  (n) => [n, `${n} days`] as const,
                )}
                value={
                  RESERVATION_DAY_CHOICES.find(
                    (n) => holds === addDays(reservedOn, n),
                  ) ?? null
                }
                onPick={(n) => setHoldsUntil(addDays(reservedOn, n))}
              />
            </Field>
          </div>
        </Section>

        {cash ? (
          <Section title="Full payment">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field
                label="Due on"
                htmlFor="c-bal"
                note="Everything after the reservation fee, in one payment."
              >
                <Input
                  id="c-bal"
                  type="date"
                  value={balanceFirstDue}
                  onChange={(e) => setBalanceFirst(e.target.value)}
                  className="h-9"
                />
              </Field>
            </div>
          </Section>
        ) : (
          <>
            {/* Down payment */}
            <Section
              title="Down payment"
              aside={
                <Toggle
                  value={dpMode}
                  onChange={(v) => {
                    // Convert what's typed, so switching doesn't lose it.
                    if (v === "amount" && dpC !== null)
                      setDpValue(trim(dpC / 100));
                    if (v === "percent" && dpC !== null && priceC)
                      setDpValue(
                        trim(Math.round((dpC / priceC) * 10000) / 100),
                      );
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
                  label={
                    dpMode === "percent"
                      ? "Down payment (% of price)"
                      : "Down payment"
                  }
                  htmlFor="c-dp"
                  note={
                    dpC !== null && priceC
                      ? dpMode === "percent"
                        ? peso(dpC)
                        : `${trim(Math.round((dpC / priceC) * 10000) / 100)}% of the price`
                      : undefined
                  }
                >
                  {dpMode === "percent" ? (
                    <Suffix
                      id="c-dp"
                      value={dpValue}
                      onChange={setDpValue}
                      suffix="%"
                    />
                  ) : (
                    <Money id="c-dp" value={dpValue} onChange={setDpValue} />
                  )}
                </Field>
                <Field
                  label="Paid over"
                  htmlFor="c-dpm"
                  note={
                    months === 1
                      ? "In one payment"
                      : schedule
                        ? `${months} × ${peso(schedule.lines.find((l) => l.kind === "DOWN_PAYMENT")?.amount ?? 0)} a month`
                        : `${months} monthly payments`
                  }
                >
                  <Suffix
                    id="c-dpm"
                    value={dpMonths}
                    onChange={setDpMonths}
                    suffix="months"
                  />
                  <Picks
                    label="Down payment over"
                    options={DOWN_PAYMENT_MONTH_CHOICES.map(
                      (n) => [n, n === 12 ? "1 year" : `${n} months`] as const,
                    )}
                    value={
                      DOWN_PAYMENT_MONTH_CHOICES.find(
                        (n) => n === Number(dpMonths),
                      ) ?? null
                    }
                    onPick={(n) => setDpMonths(String(n))}
                  />
                </Field>
                <Field
                  label="First due"
                  htmlFor="c-dpf"
                  note="Paid, the sale goes ahead: the lot is Sold."
                >
                  <Input
                    id="c-dpf"
                    type="date"
                    value={dpFirstDue}
                    onChange={(e) => setDpFirst(e.target.value)}
                    className="h-9"
                  />
                </Field>
              </div>
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={rfInDp}
                  onChange={(e) => setRfInDp(e.target.checked)}
                  className="mt-0.5 size-4 accent-ink"
                />
                <span className="text-[0.8125rem] text-ink">
                  The reservation fee counts as part of the down payment
                  <span className="block text-grey">
                    Untick if it&apos;s on top of the down payment. Either way
                    it counts toward the price.
                  </span>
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
                      <Suffix
                        id="c-term"
                        value={termMonths}
                        onChange={setTermMonths}
                        suffix="months"
                      />
                    </Field>
                    <Field
                      label="Interest"
                      htmlFor="c-int"
                      note="On the balance. 0 for none."
                    >
                      <Suffix
                        id="c-int"
                        value={interest}
                        onChange={setInterest}
                        suffix="% a year"
                      />
                    </Field>
                  </>
                ) : null}
                <Field
                  label={plan === "monthly" ? "First month due" : "Due on"}
                  htmlFor="c-bal"
                >
                  <Input
                    id="c-bal"
                    type="date"
                    value={balanceFirstDue}
                    onChange={(e) => setBalanceFirst(e.target.value)}
                    className="h-9"
                  />
                </Field>
              </div>
              <Field
                label="Late penalty"
                htmlFor="c-pen"
                note="A percent of the late amount, each month it stays late. AAAC's contracts use none."
              >
                <Suffix
                  id="c-pen"
                  value={penalty}
                  onChange={setPenalty}
                  suffix="% a month"
                  className="sm:max-w-[12rem]"
                />
              </Field>
            </Section>
          </>
        )}

        {/* Taxes */}
        <Section title="Taxes and fees at transfer">
          <ul className="divide-y divide-border/60">
            {TAXES.map(([key, label]) => (
              <li
                key={key}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5"
              >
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
            <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
              Payment schedule
            </p>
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
                {cash && discountC > 0 ? (
                  <>
                    <Row
                      label="List price"
                      value={peso(terms!.price + discountC)}
                    />
                    <Row
                      label={`Cash discount, ${trim(pct)}%`}
                      value={`−${peso(discountC)}`}
                    />
                  </>
                ) : null}
                <Row label="Price" value={peso(terms!.price)} />
                <Row
                  label="Reservation fee"
                  value={peso(terms!.reservationFee)}
                />
                {cash ? null : (
                  <Row
                    label={rfInDp ? "Rest of the down payment" : "Down payment"}
                    value={peso(
                      rfInDp
                        ? terms!.downPayment - terms!.reservationFee
                        : terms!.downPayment,
                    )}
                  />
                )}
                <Row label="Balance" value={peso(schedule.financed)} />
                {schedule.monthly ? (
                  <Row label="Monthly" value={peso(schedule.monthly)} strong />
                ) : null}
              </dl>
              <ScheduleList lines={schedule.lines} />
            </>
          ) : null}
        </section>

        <div className="space-y-2">
          <Button
            type="submit"
            size="lg"
            className="h-11 w-full"
            disabled={!canSave}
          >
            {pending
              ? "Reserving…"
              : lot
                ? `Reserve Lot ${lot.code}`
                : "Reserve lot"}
          </Button>
          {error ? (
            <p role="alert" className="text-[0.8125rem] text-cherry">
              {error}
            </p>
          ) : !lot ? (
            <p className="text-[0.8125rem] text-grey">Pick a lot.</p>
          ) : !buyerReady ? (
            <p className="text-[0.8125rem] text-grey">
              {others.length ? "Add every buyer's name." : "Add the buyer."}
            </p>
          ) : problem ? (
            <p className="text-[0.8125rem] text-cherry">{problem}</p>
          ) : (
            <p className="text-[0.8125rem] text-grey">
              The lot becomes Reserved. You can cancel later if the sale falls
              through.
            </p>
          )}
        </div>
      </aside>
    </form>
  );
}

function ScheduleList({
  lines,
}: {
  lines: ReturnType<typeof buildSchedule>["lines"];
}) {
  const [all, setAll] = useState(false);
  const shown =
    all || lines.length <= 8
      ? lines
      : [...lines.slice(0, 6), ...lines.slice(-1)];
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
              <span className="shrink-0 text-ink tabular-nums">
                {peso(l.amount)}
              </span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ─────────────────────────── Form pieces ───────────────────────────

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-grey">{label}</dt>
      <dd className={cn("text-ink tabular-nums", strong && "font-semibold")}>
        {value}
      </dd>
    </div>
  );
}
