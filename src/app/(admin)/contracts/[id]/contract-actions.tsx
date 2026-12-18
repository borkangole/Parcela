"use client";

// What can be done to a contract from its page: extend a reservation, change who pays
// the taxes, or cancel it.
import { useState, useTransition } from "react";
import { cancelContract, type ContractResult, extendReservation, updateTaxes } from "@/actions/contracts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TAX_PARTIES, TAX_PARTY_LABEL, TAXES, type TaxParty } from "@/lib/contracts";
import { MAX_RESERVATION_DAYS } from "@/data/terms";
import { addDays, formatDay } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { cn } from "@/lib/utils";

export function ExtendReservation({
  id,
  reservedOn,
  current,
  today,
}: {
  id: string;
  reservedOn: string;
  current: string | null;
  today: string;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ContractResult | null>(null);
  // A reservation holds a lot for 30 days at most, counted from the day it was made.
  const latest = addDays(reservedOn, MAX_RESERVATION_DAYS);
  const from = current && current > today ? current : today;
  const [until, setUntil] = useState(addDays(from, 7) > latest ? latest : addDays(from, 7));

  if (latest < today || (current && current >= latest)) {
    return (
      <p className="text-[0.8125rem] text-grey">
        This reservation has had its {MAX_RESERVATION_DAYS} days, the most a lot can be held. Record the first down payment, or send the
        buyer the 3 notices.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-[0.8125rem] font-medium text-ink">Extend the reservation</p>
      <p className="text-[0.75rem] text-grey">Up to {formatDay(latest)}, {MAX_RESERVATION_DAYS} days from the reservation.</p>
      <div className="flex gap-2">
        <Input
          type="date"
          value={until}
          min={today}
          max={latest}
          onChange={(e) => setUntil(e.target.value)}
          className="h-9"
          aria-label="Holds until"
        />
        <Button
          variant="outline"
          className="h-9"
          disabled={pending}
          onClick={() => {
            setResult(null);
            start(async () => setResult(await extendReservation({ id, until })));
          }}
        >
          {pending ? "Saving…" : "Extend"}
        </Button>
      </div>
      <Message result={result} />
    </div>
  );
}

export function TaxSplit({
  id,
  taxes,
  disabled,
}: {
  id: string;
  taxes: Record<(typeof TAXES)[number][0], TaxParty | null>;
  disabled: boolean;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ContractResult | null>(null);
  const initial = Object.fromEntries(TAXES.map(([k]) => [k, taxes[k] ?? "BUYER"])) as Record<(typeof TAXES)[number][0], TaxParty>;
  const [value, setValue] = useState(initial);
  const dirty = TAXES.some(([k]) => value[k] !== initial[k]);

  return (
    <div className="space-y-3">
      <ul className="space-y-2.5">
        {TAXES.map(([key, label]) => (
          <li key={key} className="space-y-1.5">
            <p className="text-[0.8125rem] text-ink">{label}</p>
            <div role="group" aria-label={label} className="inline-flex rounded-md border border-border/80 bg-muted/50 p-0.5">
              {TAX_PARTIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={disabled}
                  aria-pressed={value[key] === p}
                  onClick={() => setValue({ ...value, [key]: p })}
                  className={cn(
                    "h-7 rounded-[5px] px-2.5 text-[0.75rem] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                    value[key] === p ? "bg-card text-ink shadow-xs" : "text-grey hover:text-ink",
                  )}
                >
                  {TAX_PARTY_LABEL[p]}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {dirty ? (
        <Button
          size="sm"
          disabled={pending}
          onClick={() => {
            setResult(null);
            start(async () => setResult(await updateTaxes({ id, taxes: value })));
          }}
        >
          {pending ? "Saving…" : "Save"}
        </Button>
      ) : null}
      <Message result={result} />
    </div>
  );
}

export function CancelContract({
  id,
  lotCode,
  paid,
  noticesFirst,
}: {
  id: string;
  lotCode: string;
  paid: number;
  /** Lapsed or in default, with notices still to run: only the buyer can end it now. */
  noticesFirst: boolean;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ContractResult | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [refund, setRefund] = useState("");
  const [buyerAsked, setBuyerAsked] = useState(false);

  if (!asking) {
    return (
      <div className="space-y-2">
        <p className="text-[0.8125rem] text-grey">
          {noticesFirst
            ? "If the buyer backs out, cancel it here. If they just stopped paying, send the 3 notices instead."
            : `If the sale falls through, cancel it. Lot ${lotCode} goes back on sale.`}
        </p>
        <Button variant="outline" onClick={() => setAsking(true)}>
          Cancel contract
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setResult(null);
        start(async () => setResult(await cancelContract({ id, reason, refund, buyerAsked })));
      }}
    >
      <p className="text-[0.8125rem] text-ink">
        Cancel this contract? Lot {lotCode} becomes available again. This can&apos;t be undone.
        {paid > 0 ? ` The buyer has paid ${formatPesoExact(paid / 100)}.` : ""}
      </p>
      <div className="space-y-1.5">
        <label htmlFor="cancel-reason" className="block text-[0.8125rem] font-medium text-ink">
          Why?
        </label>
        <Textarea
          id="cancel-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          placeholder="e.g. Buyer withdrew before the down payment"
          autoFocus
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="cancel-refund" className="block text-[0.8125rem] font-medium text-ink">
          Refund to the buyer <span className="font-normal text-grey">(optional)</span>
        </label>
        <Input id="cancel-refund" value={refund} onChange={(e) => setRefund(e.target.value)} inputMode="decimal" placeholder="₱0" className="h-9" />
        <p className="text-[0.75rem] text-grey">
          After two years of installments, the Maceda Law (RA 6552) gives the buyer back at least half of what
          they&apos;ve paid.
        </p>
      </div>
      {noticesFirst ? (
        <label className="flex items-start gap-2 text-[0.8125rem] text-ink">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-ink"
            checked={buyerAsked}
            onChange={(e) => setBuyerAsked(e.target.checked)}
          />
          The buyer asked to cancel. Without this, they must get 3 notices first.
        </label>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={pending || reason.trim().length < 5 || (noticesFirst && !buyerAsked)}>
          {pending ? "Cancelling…" : "Cancel contract"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setAsking(false)} disabled={pending}>
          Keep it
        </Button>
      </div>
      <Message result={result} />
    </form>
  );
}

function Message({ result }: { result: ContractResult | null }) {
  if (!result) return null;
  return (
    <p role="status" className={cn("text-[0.8125rem]", result.ok ? "text-grey" : "text-cherry")}>
      {result.ok ? result.message : result.error}
    </p>
  );
}
