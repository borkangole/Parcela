"use client";

// Editing a contract from its page. The agent and the reservation's end date can change anytime.
// The price and payment terms can change until the buyer pays more than the reservation fee
// (the server decides; `lock` says why when they can't): the schedule is then made again, and
// the preview here shows it before saving.
import { Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { type ContractResult, updateContract } from "@/actions/contracts";
import { Field, Money, Select, Suffix, Toggle } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { BALANCE_THROUGH, BALANCE_THROUGH_LABEL, type BalanceThrough, MAX_RESERVATION_DAYS } from "@/data/terms";
import { addDays, formatDay } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { buildSchedule, checkTerms } from "@/lib/schedule";

export type EditableContract = {
  id: string;
  contractNo: string;
  status: "RESERVED" | "ACTIVE" | "COMPLETED" | "CANCELLED";
  site: string; // slug, to offer only agents who work there
  agentId: string | null;
  price: number; // centavos
  reservationFee: number;
  reservationInDownPayment: boolean;
  downPayment: number;
  downPaymentMonths: number;
  downPaymentInterestRate: number;
  termMonths: number;
  balanceThrough: BalanceThrough | null;
  interestRate: number;
  penaltyRate: number;
  reservedOn: string;
  reservationExpiresOn: string | null;
  downPaymentFirstDue: string;
  balanceFirstDue: string;
};

const peso = (c: number) => formatPesoExact(c / 100);
const amount = (c: number) => String(c / 100);
/** "1,000,000.50" or "1000000.5" → centavos, or null if it isn't a number. */
const cents = (s: string) => {
  const n = Number(s.replace(/[,\s₱]/g, ""));
  return s.trim() !== "" && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};

export function EditContract({
  contract: c,
  agents,
  lock,
}: {
  contract: EditableContract;
  agents: { id: string; name: string; role: "SELLING" | "LEAD"; sites: string[] }[];
  /** Why the terms can't change any more, or null while they still can. */
  lock: string | null;
}) {
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLElement>(null);
  return (
    <>
      <Button variant="outline" className="h-9 w-full" onClick={() => setOpen(true)}>
        <Pencil className="size-3.5" />
        Edit contract
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          initialFocus={heading}
          overlayClassName="bg-black/10 supports-backdrop-filter:backdrop-blur-none"
          className="gap-0 overflow-y-auto p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[32rem]"
        >
          <header ref={heading} tabIndex={-1} className="border-b border-border/80 px-6 pt-6 pb-5 outline-none">
            <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">Edit {c.contractNo}</p>
            <SheetTitle className="mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
              Change the contract
            </SheetTitle>
            <SheetDescription className="mt-2 text-[0.875rem] text-grey">
              Buyers are changed on the contract page; their contact details, on the Buyers page.
            </SheetDescription>
          </header>
          {open ? <EditForm c={c} agents={agents} lock={lock} onDone={() => setOpen(false)} /> : null}
        </SheetContent>
      </Sheet>
    </>
  );
}

function EditForm({
  c,
  agents,
  lock,
  onDone,
}: {
  c: EditableContract;
  agents: { id: string; name: string; role: "SELLING" | "LEAD"; sites: string[] }[];
  lock: string | null;
  onDone: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ContractResult | null>(null);

  const [agentId, setAgentId] = useState(c.agentId ?? "");
  const [until, setUntil] = useState(c.reservationExpiresOn ?? "");
  // The terms, as text while typing.
  const [price, setPrice] = useState(amount(c.price));
  const [fee, setFee] = useState(amount(c.reservationFee));
  const [feeInDp, setFeeInDp] = useState(c.reservationInDownPayment);
  const [dp, setDp] = useState(amount(c.downPayment));
  const [dpMonths, setDpMonths] = useState(String(c.downPaymentMonths));
  const [dpRate, setDpRate] = useState(String(c.downPaymentInterestRate));
  const [through, setThrough] = useState<BalanceThrough | "">(c.balanceThrough ?? "");
  const [termMonths, setTermMonths] = useState(String(c.termMonths));
  const [interest, setInterest] = useState(String(c.interestRate));
  const [penalty, setPenalty] = useState(String(c.penaltyRate));
  const [reservedOn, setReservedOn] = useState(c.reservedOn);
  const [dpFirst, setDpFirst] = useState(c.downPaymentFirstDue);
  const [balanceFirst, setBalanceFirst] = useState(c.balanceFirstDue);

  const choices = agents.filter((a) => a.sites.includes(c.site) || a.id === c.agentId);
  const inHouse = through === "IN_HOUSE" || through === "";
  const months = Math.floor(Number(termMonths) || 0);
  const p = cents(price);
  const f = cents(fee);
  const d = cents(dp);
  const terms =
    p !== null && f !== null && d !== null
      ? {
          price: p,
          reservationFee: f,
          reservationInDownPayment: feeInDp,
          downPayment: d,
          downPaymentMonths: Math.floor(Number(dpMonths) || 0),
          downPaymentInterestRate: Number(dpRate) || 0,
          termMonths: inHouse ? months : 0,
          interestRate: inHouse ? Number(interest) || 0 : 0,
          reservedOn,
          downPaymentFirstDue: dpFirst,
          balanceFirstDue: balanceFirst,
          balanceThrough: (through || null) as BalanceThrough | null,
        }
      : null;
  const problem = lock ? null : terms ? checkTerms(terms) : "Check the amounts: numbers only, like 20000 or 20,000.50.";
  const schedule = !lock && terms && !problem ? buildSchedule(terms) : null;
  const latest = addDays(lock ? c.reservedOn : reservedOn, MAX_RESERVATION_DAYS);

  function save() {
    setResult(null);
    start(async () => {
      const r = await updateContract({
        id: c.id,
        agentId,
        reservationExpiresOn: c.status === "RESERVED" && until ? until : undefined,
        terms:
          lock || !terms
            ? undefined
            : {
                price: (terms.price / 100).toFixed(2),
                reservationFee: (terms.reservationFee / 100).toFixed(2),
                reservationInDownPayment: terms.reservationInDownPayment,
                downPayment: (terms.downPayment / 100).toFixed(2),
                downPaymentMonths: terms.downPaymentMonths,
                downPaymentInterestRate: String(terms.downPaymentInterestRate),
                termMonths: terms.termMonths,
                balanceThrough: terms.balanceThrough,
                interestRate: String(terms.interestRate),
                penaltyRate: penalty,
                reservedOn,
                downPaymentFirstDue: dpFirst,
                balanceFirstDue: balanceFirst,
              },
      });
      setResult(r);
      if (r.ok) {
        router.refresh();
        if (r.message !== "Nothing changed.") onDone();
      }
    });
  }

  return (
    <div className="space-y-6 px-6 py-6">
      <div className="space-y-4">
        <Field label="Agent" htmlFor="e-agent" note="Their commission moves with the sale, until it's paid out.">
          <Select id="e-agent" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">No agent (direct sale)</option>
            {choices.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.role === "LEAD" ? " (lead agent)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        {c.status === "RESERVED" ? (
          <Field
            label="Reservation holds until"
            htmlFor="e-until"
            note={`Up to ${formatDay(latest)}, ${MAX_RESERVATION_DAYS} days from the reservation.`}
          >
            <Input
              id="e-until"
              type="date"
              value={until}
              max={latest}
              onChange={(e) => setUntil(e.target.value)}
              className="h-9"
            />
          </Field>
        ) : null}
      </div>

      <section className="space-y-4 border-t border-border/80 pt-6">
        <h3 className="text-[0.875rem] font-semibold text-ink">Price and payment terms</h3>
        {lock ? (
          <p className="rounded-md bg-muted/60 px-3 py-2 text-[0.8125rem] text-ink">{lock}</p>
        ) : (
          <>
            <p className="text-[0.8125rem] text-grey">
              The buyer hasn&apos;t paid more than the reservation fee yet, so these can still change. Saving makes the
              payment schedule again from them.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Price" htmlFor="e-price">
                <Money id="e-price" value={price} onChange={setPrice} />
              </Field>
              <Field label="Reserved on" htmlFor="e-reserved">
                <Input
                  id="e-reserved"
                  type="date"
                  value={reservedOn}
                  onChange={(e) => setReservedOn(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field label="Reservation fee" htmlFor="e-fee">
                <Money id="e-fee" value={fee} onChange={setFee} />
              </Field>
              <Field label="Down payment (in all)" htmlFor="e-dp">
                <Money id="e-dp" value={dp} onChange={setDp} />
              </Field>
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-[0.8125rem] text-ink">
              <input
                type="checkbox"
                checked={feeInDp}
                onChange={(e) => setFeeInDp(e.target.checked)}
                className="size-4 accent-ink"
              />
              The reservation fee counts as part of the down payment
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Down payment over" htmlFor="e-dpm">
                <Suffix id="e-dpm" value={dpMonths} onChange={setDpMonths} suffix="months" />
              </Field>
              <Field label="Down payment interest" htmlFor="e-dpr">
                <Suffix id="e-dpr" value={dpRate} onChange={setDpRate} suffix="% a month" />
              </Field>
              <Field label="First down payment due" htmlFor="e-dpf">
                <Input
                  id="e-dpf"
                  type="date"
                  value={dpFirst}
                  onChange={(e) => setDpFirst(e.target.value)}
                  className="h-9"
                />
              </Field>
              <Field label="Late penalty" htmlFor="e-pen">
                <Suffix id="e-pen" value={penalty} onChange={setPenalty} suffix="% a month" />
              </Field>
            </div>
            <div className="space-y-1.5">
              <p className="text-[0.8125rem] font-medium text-ink">Balance paid through</p>
              <Toggle
                // Contracts from before the choice existed have none: they're paid in-house.
                value={through || "IN_HOUSE"}
                onChange={(v) => setThrough(v as BalanceThrough)}
                options={BALANCE_THROUGH.map((b) => [b, BALANCE_THROUGH_LABEL[b]] as const)}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {inHouse ? (
                <>
                  <Field label="In-house months" htmlFor="e-term" note="0 = the balance in one payment.">
                    <Suffix id="e-term" value={termMonths} onChange={setTermMonths} suffix="months" />
                  </Field>
                  <Field label="Interest" htmlFor="e-int">
                    <Suffix id="e-int" value={interest} onChange={setInterest} suffix="% a year" />
                  </Field>
                </>
              ) : null}
              <Field
                label="Balance due"
                htmlFor="e-bal"
                note={inHouse && months > 0 ? "The first monthly payment." : "Paid in one go."}
              >
                <Input
                  id="e-bal"
                  type="date"
                  value={balanceFirst}
                  onChange={(e) => setBalanceFirst(e.target.value)}
                  className="h-9"
                />
              </Field>
            </div>

            {problem ? (
              <p role="alert" className="text-[0.8125rem] text-cherry">
                {problem}
              </p>
            ) : schedule ? (
              <dl className="space-y-1 rounded-md border border-border/80 px-4 py-3 text-[0.8125rem]">
                <Pair k="New schedule" v={`${schedule.lines.length} payments`} />
                <Pair k="Buyer pays in all" v={peso(schedule.total)} />
                {schedule.monthly ? <Pair k="Each month (balance)" v={peso(schedule.monthly)} /> : null}
                {p !== c.price ? <Pair k="Price before" v={peso(c.price)} /> : null}
              </dl>
            ) : null}
          </>
        )}
      </section>

      {result ? (
        <p
          role={result.ok ? "status" : "alert"}
          className={result.ok ? "text-[0.8125rem] text-grey" : "text-[0.8125rem] text-cherry"}
        >
          {result.ok ? result.message : result.error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button className="h-10" disabled={pending || Boolean(problem)} onClick={save}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Button variant="outline" className="h-10" disabled={pending} onClick={onDone}>
          Close
        </Button>
      </div>
    </div>
  );
}

function Pair({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-grey">{k}</dt>
      <dd className="text-right text-ink tabular-nums">{v}</dd>
    </div>
  );
}
