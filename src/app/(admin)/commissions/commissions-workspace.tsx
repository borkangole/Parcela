"use client";

// The Commissions page body: the figures, the standard rule, and the list of commissions
// with paying out (one or several at a time) and undoing a payout made by mistake.
import { Check, Pencil } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { type CommissionResult, markCommissionsPaid, undoCommissionPayout, updateCommissionRule } from "@/actions/commissions";
import { Chip, Chips } from "@/components/app/chips";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { COMMISSION_TRIGGERS, type CommissionTrigger, TRIGGER_LABEL, describeRule } from "@/lib/commissions";
import { formatDay } from "@/lib/dates";
import { formatPeso, formatPesoExact } from "@/lib/format";
import type { CommissionRow, CommissionRule } from "@/lib/queries/commissions";
import { cn } from "@/lib/utils";

type Show = "READY" | "PENDING" | "PAID" | "ALL";
const peso = (c: number) => formatPesoExact(c / 100);
const selectClass =
  "h-9 rounded-lg border border-input bg-transparent px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

export function CommissionsWorkspace({
  rows,
  rule,
  today,
  canPay,
  canEditRule,
}: {
  rows: CommissionRow[];
  rule: CommissionRule;
  today: string;
  canPay: boolean;
  canEditRule: boolean;
}) {
  const [agentId, setAgentId] = useState("");
  const mine = agentId ? rows.filter((r) => r.agentId === agentId) : rows;
  const ready = mine.filter((r) => r.status === "ELIGIBLE");
  const pending = mine.filter((r) => r.status === "PENDING");
  const paid = mine.filter((r) => r.status === "PAID");
  const [show, setShow] = useState<Show>(ready.length ? "READY" : rows.length ? "ALL" : "READY");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState<CommissionRow[] | null>(null);
  const [undoing, setUndoing] = useState<CommissionRow | null>(null);
  const [result, setResult] = useState<CommissionResult | null>(null);

  const agents = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rows) m.set(r.agentId, r.agentName);
    return [...m].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);

  const year = today.slice(0, 4);
  const paidThisYear = paid.filter((r) => r.paidOn?.startsWith(year));
  const sum = (list: CommissionRow[]) => list.reduce((s, r) => s + r.amount, 0);
  const list = show === "READY" ? ready : show === "PENDING" ? pending : show === "PAID" ? paid : mine;
  const pickedRows = ready.filter((r) => picked.has(r.id));

  function toggle(id: string) {
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  return (
    <div className="space-y-6">
      <section className="grid grid-cols-1 overflow-hidden rounded-lg border border-border/80 bg-card sm:grid-cols-3">
        <Figure label="Ready to pay" value={formatPeso(Math.round(sum(ready) / 100))} note={count(ready.length)} />
        <Figure
          label="Not earned yet"
          value={formatPeso(Math.round(sum(pending) / 100))}
          note={pending.length ? `${count(pending.length)}, waiting on the buyers' payments` : count(0)}
          className="sm:border-l"
        />
        <Figure
          label={`Paid in ${year}`}
          value={formatPeso(Math.round(sum(paidThisYear) / 100))}
          note={count(paidThisYear.length)}
          className="sm:border-l"
        />
      </section>

      <RuleCard rule={rule} canEdit={canEditRule} />

      <section className="min-w-0 rounded-lg border border-border/80 bg-card">
        <div className="flex flex-col gap-4 border-b border-border/80 p-6 lg:flex-row lg:items-center lg:justify-between">
          <Chips label="Show">
            <Chip active={show === "READY"} onClick={() => setShow("READY")} count={ready.length}>
              Ready to pay
            </Chip>
            <Chip active={show === "PENDING"} onClick={() => setShow("PENDING")} count={pending.length}>
              Not earned yet
            </Chip>
            <Chip active={show === "PAID"} onClick={() => setShow("PAID")} count={paid.length}>
              Paid
            </Chip>
            <Chip active={show === "ALL"} onClick={() => setShow("ALL")} count={mine.length}>
              All
            </Chip>
          </Chips>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="c-agent" className="sr-only">
              Agent
            </label>
            <select
              id="c-agent"
              value={agentId}
              onChange={(e) => {
                setAgentId(e.target.value);
                setPicked(new Set());
              }}
              className={cn(selectClass, "min-w-[11rem]")}
            >
              <option value="">All agents</option>
              {agents.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
            {canPay && show === "READY" ? (
              <Button className="h-9" disabled={pickedRows.length === 0} onClick={() => setPaying(pickedRows)}>
                {pickedRows.length === 0 ? "Pick the ones you paid" : `Mark ${pickedRows.length} paid · ${peso(sum(pickedRows))}`}
              </Button>
            ) : null}
          </div>
        </div>

        {result ? (
          <p
            role="status"
            className={cn("border-b border-border/80 px-6 py-3 text-[0.8125rem]", result.ok ? "bg-muted/50 text-ink" : "text-cherry")}
          >
            {result.ok ? result.message : result.error}
          </p>
        ) : null}

        {list.length === 0 ? (
          <p className="px-6 py-14 text-center text-[0.875rem] text-grey">
            {rows.length === 0
              ? "No commissions yet. One is added for every sale that has an agent."
              : show === "READY"
                ? "Nothing to pay right now. A commission is ready once the buyer has paid enough."
                : show === "PENDING"
                  ? "Every commission has been earned."
                  : show === "PAID"
                    ? "No commission has been paid yet."
                    : "No commissions for this agent."}
          </p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-[0.875rem] md:min-w-[52rem]">
              <thead>
                <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                  {canPay && show === "READY" ? (
                    <th className="w-10 py-3 pl-6 font-normal">
                      <input
                        type="checkbox"
                        aria-label="Pick all"
                        className="size-4 accent-ink"
                        checked={ready.length > 0 && pickedRows.length === ready.length}
                        onChange={(e) => setPicked(e.target.checked ? new Set(ready.map((r) => r.id)) : new Set())}
                      />
                    </th>
                  ) : null}
                  <th className={cn("py-3 pr-3 font-normal", canPay && show === "READY" ? "pl-3" : "pl-6")}>Agent</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Sale</th>
                  <th className="px-3 py-3 text-right font-normal">Commission</th>
                  <th className="hidden px-3 py-3 font-normal md:table-cell">Status</th>
                  <th className="py-3 pr-6 pl-3 text-right font-normal">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {list.map((r) => (
                  <tr key={r.id} className={cn(r.status === "CANCELLED" && "text-grey")}>
                    {canPay && show === "READY" ? (
                      <td className="py-3 pl-6">
                        <input
                          type="checkbox"
                          aria-label={`Pick ${r.agentName}'s commission for ${r.contractNo}`}
                          className="size-4 accent-ink"
                          checked={picked.has(r.id)}
                          onChange={() => toggle(r.id)}
                        />
                      </td>
                    ) : null}
                    <td className={cn("py-3 pr-3", canPay && show === "READY" ? "pl-3" : "pl-6")}>
                      <span className={r.status === "CANCELLED" ? "" : "font-medium text-ink"}>{r.agentName}</span>
                      {r.role === "LEAD" ? (
                        <p className="mt-0.5 text-[0.75rem] text-grey">Lead override · sold by {r.sellerName ?? "their team"}</p>
                      ) : null}
                      {/* On a phone the sale and its state sit under the agent */}
                      <div className="mt-0.5 space-y-1 text-[0.75rem] md:hidden">
                        <p className="text-grey">
                          <Link href={`/contracts/${r.contractId}`} className="text-ink underline-offset-4 hover:underline">
                            {r.buyerName}
                          </Link>{" "}
                          · Lot {r.lotCode}
                        </p>
                        <Status row={r} />
                      </div>
                    </td>
                    <td className="hidden px-3 py-3 md:table-cell">
                      <Link href={`/contracts/${r.contractId}`} className="text-ink underline-offset-4 hover:underline">
                        {r.buyerName}
                      </Link>
                      <p className="mt-0.5 text-[0.75rem] text-grey">
                        Lot {r.lotCode} · {r.contractNo} · {formatDay(r.reservedOn)}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      <span className={cn("font-medium", r.status === "CANCELLED" ? "line-through" : "text-ink")}>
                        {peso(r.amount)}
                      </span>
                      <p className="mt-0.5 text-[0.75rem] text-grey">
                        {r.rate}% of {formatPeso(Math.round(r.price / 100))}
                        {r.role === "LEAD" ? " · lead" : ""}
                        {r.ownRate ? " · own rate" : ""}
                      </p>
                    </td>
                    <td className="hidden px-3 py-3 md:table-cell">
                      <Status row={r} />
                    </td>
                    <td className="py-3 pr-6 pl-3 text-right">
                      {canPay && r.status === "ELIGIBLE" && show !== "READY" ? (
                        <Button size="sm" onClick={() => setPaying([r])}>
                          Mark paid
                        </Button>
                      ) : null}
                      {canPay && r.status === "PAID" ? (
                        <Button size="sm" variant="ghost" onClick={() => setUndoing(r)}>
                          Undo payout
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <PayDialog
        rows={paying}
        today={today}
        onClose={() => setPaying(null)}
        onDone={(r) => {
          setResult(r);
          if (r.ok) {
            setPaying(null);
            setPicked(new Set());
          }
        }}
      />
      <UndoDialog
        row={undoing}
        onClose={() => setUndoing(null)}
        onDone={(r) => {
          setResult(r);
          if (r.ok) setUndoing(null);
        }}
      />
    </div>
  );
}

const count = (n: number) => `${n} ${n === 1 ? "commission" : "commissions"}`;

function Status({ row: r }: { row: CommissionRow }) {
  if (r.status === "PAID") {
    return (
      <div>
        <p className="inline-flex items-center gap-1 text-ink">
          <Check className="size-3.5" /> Paid {r.paidOn ? formatDay(r.paidOn) : ""}
        </p>
        {r.reference ? <p className="mt-0.5 font-mono text-[0.75rem] text-grey">{r.reference}</p> : null}
        {r.contractStatus === "CANCELLED" ? (
          <p className="mt-0.5 text-[0.75rem] text-cherry">The sale was cancelled after this was paid</p>
        ) : null}
      </div>
    );
  }
  if (r.status === "ELIGIBLE") {
    return (
      <div>
        <p className="font-medium text-ink">Ready to pay</p>
        {r.eligibleOn ? <p className="mt-0.5 text-[0.75rem] text-grey">Earned {formatDay(r.eligibleOn)}</p> : null}
      </div>
    );
  }
  if (r.status === "CANCELLED") {
    return <p>Cancelled with the sale</p>;
  }
  const left = Math.max(r.needed - r.paid, 0);
  const share = Math.min(r.paid / r.needed, 1);
  return (
    <div className="max-w-[13rem]">
      <p className="text-ink">Not earned yet</p>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-silver/60" aria-hidden>
        <div className="h-full rounded-full bg-ink" style={{ width: `${share * 100}%` }} />
      </div>
      <p className="mt-1 text-[0.75rem] text-grey tabular-nums">{peso(left)} more from the buyer</p>
    </div>
  );
}

// ─────────────────────────── The standard rule ───────────────────────────

function RuleCard({ rule, canEdit }: { rule: CommissionRule; canEdit: boolean }) {
  const [editing, setEditing] = useState(false);
  const [rate, setRate] = useState(String(rule.rate));
  const [leadRate, setLeadRate] = useState(String(rule.leadRate));
  const [trigger, setTrigger] = useState<CommissionTrigger>(rule.trigger);
  const [share, setShare] = useState(rule.triggerPercent === null ? "" : String(rule.triggerPercent));
  const [result, setResult] = useState<CommissionResult | null>(null);
  const [pending, start] = useTransition();

  function reset() {
    setRate(String(rule.rate));
    setLeadRate(String(rule.leadRate));
    setTrigger(rule.trigger);
    setShare(rule.triggerPercent === null ? "" : String(rule.triggerPercent));
  }

  return (
    <section className="rounded-lg border border-border/80 bg-card px-6 py-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">Standard commission</p>
          <p className="mt-1.5 text-[0.9375rem] text-ink">{describeRule(rule)}.</p>
          <p className="mt-1 text-[0.8125rem] text-grey">
            A lead agent gets their share on every sale by the selling agents on their team. An agent with their own rate
            on the Agents page gets that rate instead. Each sale keeps the rates it was made with.
          </p>
        </div>
        {canEdit && !editing ? (
          <Button
            variant="outline"
            className="h-9 shrink-0"
            onClick={() => {
              reset();
              setResult(null);
              setEditing(true);
            }}
          >
            <Pencil />
            Change
          </Button>
        ) : null}
      </div>

      {result && !editing ? (
        <p role="status" className="mt-3 text-[0.8125rem] text-ink">
          {result.ok ? result.message : result.error}
        </p>
      ) : null}

      {editing ? (
        <form
          className="mt-5 space-y-4 border-t border-border/80 pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            setResult(null);
            start(async () => {
              const r = await updateCommissionRule({
                rate,
                leadRate,
                trigger,
                triggerPercent: trigger === "ON_PERCENT_PAID" ? share : null,
              });
              setResult(r);
              if (r.ok) setEditing(false);
            });
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <PercentField id="r-rate" label="Selling agent" note="Of the price, to the agent who made the sale" value={rate} onChange={setRate} />
            <PercentField
              id="r-lead"
              label="Lead agent"
              note="Of the price, to the selling agent's lead, on top"
              value={leadRate}
              onChange={setLeadRate}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
            <div className="space-y-1.5">
              <label htmlFor="r-trigger" className="block text-[0.8125rem] font-medium text-ink">
                Earned when
              </label>
              <select
                id="r-trigger"
                value={trigger}
                onChange={(e) => setTrigger(e.target.value as CommissionTrigger)}
                className={cn(selectClass, "w-full")}
              >
                {COMMISSION_TRIGGERS.map((t) => (
                  <option key={t} value={t}>
                    {TRIGGER_LABEL[t].replace(/^./, (c) => c.toUpperCase())}
                  </option>
                ))}
              </select>
            </div>
            {trigger === "ON_PERCENT_PAID" ? (
              <div className="space-y-1.5">
                <label htmlFor="r-share" className="block text-[0.8125rem] font-medium text-ink">
                  Share paid
                </label>
                <div className="relative">
                  <Input
                    id="r-share"
                    value={share}
                    onChange={(e) => setShare(e.target.value)}
                    inputMode="decimal"
                    placeholder="30"
                    className="h-9 pr-8 tabular-nums"
                  />
                  <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[0.875rem] text-grey">
                    %
                  </span>
                </div>
              </div>
            ) : null}
          </div>
          <p className="text-[0.8125rem] text-grey">
            A new rate applies to sales made from now on. A new &ldquo;earned when&rdquo; applies to every commission not paid yet.
          </p>
          {result && !result.ok ? <p className="text-[0.8125rem] text-cherry">{result.error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save rule"}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function PercentField({
  id,
  label,
  note,
  value,
  onChange,
}: {
  id: string;
  label: string;
  note: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[0.8125rem] font-medium text-ink">
        {label}
      </label>
      <div className="relative">
        <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" className="h-9 pr-8 tabular-nums" />
        <span aria-hidden className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[0.875rem] text-grey">
          %
        </span>
      </div>
      <p className="text-[0.75rem] text-grey">{note}</p>
    </div>
  );
}

// ─────────────────────────── Dialogs ───────────────────────────

function PayDialog({
  rows,
  today,
  onClose,
  onDone,
}: {
  rows: CommissionRow[] | null;
  today: string;
  onClose: () => void;
  onDone: (r: CommissionResult) => void;
}) {
  const [paidOn, setPaidOn] = useState(today);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const total = (rows ?? []).reduce((s, r) => s + r.amount, 0);
  const people = [...new Set((rows ?? []).map((r) => r.agentName))];

  function close() {
    setReference("");
    setPaidOn(today);
    setError(null);
    onClose();
  }

  return (
    <Dialog open={rows !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        {rows ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const r = await markCommissionsPaid({ ids: rows.map((x) => x.id), paidOn, reference });
                if (!r.ok) return setError(r.error);
                setReference("");
                onDone(r);
              });
            }}
          >
            <DialogTitle>
              Mark {rows.length === 1 ? "this commission" : `${rows.length} commissions`} paid?
            </DialogTitle>
            <DialogDescription>
              {peso(total)} to {people.length <= 2 ? people.join(" and ") : `${people.length} agents`}
              {rows.length === 1 ? ` for ${rows[0].contractNo}, Lot ${rows[0].lotCode}` : ""}. Record it once the money has gone
              out.
            </DialogDescription>
            <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
              <div className="space-y-1.5">
                <label htmlFor="pay-date" className="block text-[0.8125rem] font-medium text-ink">
                  Paid on
                </label>
                <Input id="pay-date" type="date" value={paidOn} max={today} onChange={(e) => setPaidOn(e.target.value)} className="h-9" />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="pay-ref" className="block text-[0.8125rem] font-medium text-ink">
                  Voucher or reference
                </label>
                <Input
                  id="pay-ref"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. CV-0042"
                  className="h-9 font-mono"
                  autoFocus
                />
              </div>
            </div>
            {error ? <p className="text-[0.8125rem] text-cherry">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={close} disabled={pending}>
                Not yet
              </Button>
              <Button type="submit" disabled={pending || reference.trim().length < 2}>
                {pending ? "Saving…" : "Mark paid"}
              </Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function UndoDialog({
  row,
  onClose,
  onDone,
}: {
  row: CommissionRow | null;
  onClose: () => void;
  onDone: (r: CommissionResult) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function close() {
    setReason("");
    setError(null);
    onClose();
  }

  return (
    <Dialog open={row !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-md">
        {row ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              start(async () => {
                const r = await undoCommissionPayout({ id: row.id, reason });
                if (!r.ok) return setError(r.error);
                setReason("");
                onDone(r);
              });
            }}
          >
            <DialogTitle>Undo the payout to {row.agentName}?</DialogTitle>
            <DialogDescription>
              Only for a payout recorded by mistake. {peso(row.amount)} for {row.contractNo} goes back to unpaid. The record of it
              stays in the history, with your reason.
            </DialogDescription>
            <div className="space-y-1.5">
              <label htmlFor="undo-reason" className="block text-[0.8125rem] font-medium text-ink">
                Why?
              </label>
              <Textarea
                id="undo-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder="e.g. Marked the wrong agent's commission"
                autoFocus
              />
            </div>
            {error ? <p className="text-[0.8125rem] text-cherry">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={close} disabled={pending}>
                Keep it
              </Button>
              <Button type="submit" variant="destructive" disabled={pending || reason.trim().length < 5}>
                {pending ? "Undoing…" : "Undo payout"}
              </Button>
            </div>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Figure({ label, value, note, className }: { label: string; value: string; note?: string; className?: string }) {
  return (
    <div className={cn("border-border/80 px-6 py-5 max-sm:not-last:border-b", className)}>
      <p className="font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">{label}</p>
      <p className="mt-1.5 text-[1.375rem] font-semibold tracking-[-0.01em] text-ink tabular-nums">{value}</p>
      {note ? <p className="mt-0.5 text-[0.75rem] text-grey">{note}</p> : null}
    </div>
  );
}
