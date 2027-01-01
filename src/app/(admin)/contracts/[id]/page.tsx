// One contract: the money at a glance, the full payment schedule, the people, the terms,
// and what can be done next (extend a reservation, change the tax split, cancel).
import { ArrowUpRight, Check, FileText, MessageSquare, Phone, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ContractStatusBadge } from "@/components/contracts/contract-status";
import { History } from "@/components/people/history";
import { Skeleton } from "@/components/ui/skeleton";
import { describeContractEvent } from "@/lib/audit-text";
import { type AllocatedLine, MISSED_FOR_DEFAULT, type Standing } from "@/lib/contracts";
import { describeFollowUp, formatDay } from "@/lib/dates";
import { formatDateTime, formatNumber, formatPesoExact } from "@/lib/format";
import { penaltySoFar } from "@/lib/payments";
import { can } from "@/lib/permissions";
import { buyerNames, getBuyers, getContract, suggestReceiptNo } from "@/lib/queries/contracts";
import { COMMISSION_STATUS_LABEL } from "@/lib/commissions";
import { getCommissions } from "@/lib/queries/commissions";
import { getAuditEvents } from "@/lib/queries/people";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";
import { ORDINAL, paidTwoYears } from "@/lib/notices";
import { contractTermsLock } from "@/actions/contracts";
import { contractDeleteBlock, contractFromReport } from "@/lib/deletes";
import { getActiveAgents } from "@/lib/queries/inquiries";
import { CancelContract, ExtendReservation, TaxSplit } from "./contract-actions";
import { DeleteContract } from "./contract-delete";
import { EditContract } from "./contract-edit";
import { ContractBuyers } from "./contract-buyers";
import { ContractPayments } from "./contract-payments";
import { ForfeitureSteps } from "./forfeiture-steps";
import { ScheduleFold } from "./schedule-fold";

export const metadata: Metadata = { title: "Contract | Parcela" };

export default function ContractPage({ params, searchParams }: PageProps<"/contracts/[id]">) {
  return (
    <Suspense fallback={<ContractSkeleton />}>
      <Contract params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const peso = (c: number) => formatPesoExact(c / 100);

async function Contract({ params, searchParams }: PageProps<"/contracts/[id]">) {
  await connection();
  const user = await requirePermission({ contract: ["view"], agent: ["manage"] });
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const c = await getContract(id);
  if (!c) notFound();
  const [events, suggestedReceipt, commissionRows, allBuyers, agentChoices, termsLock, deleteBlock, fromReport] = await Promise.all([
    getAuditEvents("contract", [c.id]),
    suggestReceiptNo(),
    c.agent ? getCommissions({ contractId: c.id }) : Promise.resolve([]),
    // For adding someone already in Parcela as another buyer.
    c.status !== "CANCELLED" ? getBuyers() : Promise.resolve([]),
    // Editing: who can take the sale, and whether the terms can still change.
    c.status !== "CANCELLED" ? getActiveAgents() : Promise.resolve([]),
    contractTermsLock(c.id),
    contractDeleteBlock(c.id),
    contractFromReport(c.id),
  ]);
  // The first down payment's and the balance's due days, from the schedule as it stands.
  const dpFirstDue =
    c.schedule.find((l) => l.kind === "DOWN_PAYMENT")?.dueOn ??
    c.schedule.find((l) => l.kind !== "RESERVATION")?.dueOn ??
    c.reservedOn;
  const balanceFirstDue = c.schedule.find((l) => l.kind === "MONTHLY" || l.kind === "BALANCE")?.dueOn ?? dpFirstDue;
  const buyerChoices = allBuyers.map((b) => ({ id: b.id, fullName: b.fullName, phone: b.phone }));

  const total = c.schedule.reduce((s, l) => s + l.amount, 0);
  const late = c.schedule.filter((l) => l.state === "LATE").reduce((s, l) => s + l.amount - l.paid, 0);
  const lateSince = c.schedule.find((l) => l.state === "LATE")?.dueOn ?? null;
  const penalty = penaltySoFar(late, lateSince, c.penaltyRate, c.today);
  const open = c.status !== "CANCELLED";
  const holds = c.reservationExpiresOn ? describeFollowUp(c.reservationExpiresOn, c.today) : null;

  // On a phone the schedule folds to what matters now: everything late, due or part-paid,
  // and the next three. Paid lines fold into one summary row.
  const unpaid = c.schedule.filter((l) => l.state !== "PAID");
  const keep = new Set([
    ...unpaid.filter((l) => l.state !== "UPCOMING").map((l) => l.number),
    ...unpaid
      .filter((l) => l.state === "UPCOMING")
      .slice(0, 3)
      .map((l) => l.number),
  ]);
  const paidLines = c.schedule.filter((l) => l.state === "PAID");
  const folded = c.schedule.length - keep.size;
  const phone = c.buyer.phone ? c.buyer.phone.replace(/[^\d+]/g, "") : null;

  // On a phone: the folded schedule, then payments (with Record payment), then the details.
  return (
    <div className="dash-enter flex flex-col gap-6">
      {/* Title, and the buyer's statement */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
            <Link href="/contracts" className="hover:text-ink">
              Contracts
            </Link>{" "}
            / {c.contractNo}
          </p>
          <h1 className="mt-2 text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-ink">
            Lot {c.lot.code} · {buyerNames(c.buyer.fullName, c.coBuyers)}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.875rem] text-grey">
            <ContractStatusBadge status={c.status} forfeited={c.forfeited} />
            <span aria-hidden>·</span>
            <span>Reserved {formatDay(c.reservedOn)}</span>
            {c.status === "RESERVED" && holds ? (
              <>
                <span aria-hidden>·</span>
                <span className={holds.late ? "font-medium text-cherry" : ""}>
                  {holds.late ? `Reservation lapsed ${formatDay(c.reservationExpiresOn!)}` : `Holds until ${formatDay(c.reservationExpiresOn!)}`}
                </span>
              </>
            ) : null}
          </div>
        </div>
        <Link
          href={`/contracts/${c.id}/statement`}
          className="inline-flex h-9 items-center gap-2 rounded-md border border-border/80 bg-card px-3 text-[0.875rem] font-medium text-ink transition-colors hover:border-silver"
        >
          <FileText className="size-4" />
          Statement of account
        </Link>
      </div>

      {sp.new === "1" ? (
        <p className="flex items-center gap-2 rounded-lg border border-ink/15 bg-muted/50 px-4 py-3 text-[0.875rem] text-ink">
          <Check className="size-4" />
          Saved. Lot {c.lot.code} is reserved for {c.buyer.fullName}, and the payment schedule is set.
        </p>
      ) : null}

      {!open ? (
        <section className="rounded-lg border border-border/80 bg-muted/40 px-6 py-5 text-[0.875rem]">
          <p className="font-medium text-ink">{c.forfeited ? "Forfeited" : "Cancelled"} {c.cancelledAt ? formatDateTime(new Date(c.cancelledAt)) : ""}</p>
          <p className="mt-1 text-grey">{c.cancelReason}</p>
          {c.refund !== null ? <p className="mt-1 text-ink">Refund: {peso(c.refund)}</p> : null}
          {c.forfeited && c.paid > 0 ? <p className="mt-1 text-ink">Kept: {peso(c.paid)}</p> : null}
          {c.forfeited && c.notices.length ? (
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
              {c.notices.slice(-3).map((n) => (
                <Link key={n.id} href={`/contracts/${c.id}/notices/${n.id}`} className="text-grey underline underline-offset-4 hover:text-ink">
                  {ORDINAL[n.number]} notice, {formatDay(n.issuedOn)}
                </Link>
              ))}
            </p>
          ) : null}
        </section>
      ) : null}

      {/* Missed payments: one short of a default, or in one (from the Contract to Sell) */}
      {open && c.standing.level !== "GOOD" ? <StandingNotice standing={c.standing} late={late} /> : null}

      {/* Lapsed or in default: the 3 notices, and forfeiting after them */}
      {c.forfeiture ? (
        <ForfeitureSteps
          contractId={c.id}
          lotCode={c.lot.code}
          forfeiture={c.forfeiture}
          paid={c.paid}
          pending={c.pending}
          twoYearsPaid={c.forfeiture.reason === "PAYMENTS_MISSED" && paidTwoYears(c.schedule, c.paid, c.monthly)}
        />
      ) : null}

      {/* Money at a glance */}
      <section className="grid grid-cols-2 overflow-hidden rounded-lg border border-border/80 bg-card lg:grid-cols-4">
        <Figure label="Price" value={peso(c.price)} />
        <Figure label="Total to pay" value={peso(total)} note={c.interestRate ? `With ${c.interestRate}% interest a year` : undefined} />
        <Figure
          label="Paid"
          value={peso(c.paid)}
          note={
            total
              ? `${Math.round((c.paid / total) * 100)}%${
                  c.possession ? ` · possession ${c.possession.reached ? "point reached" : `at ${c.possession.percent}%`}` : ""
                }`
              : undefined
          }
        />
        <Figure
          label={late > 0 ? "Late" : "Left to pay"}
          value={peso(late > 0 ? late : Math.max(total - c.paid, 0))}
          danger={late > 0}
          note={
            late > 0
              ? `${peso(Math.max(total - c.paid, 0))} left in all${penalty ? ` · penalty so far ${peso(penalty)}` : ""}`
              : c.pending
                ? `${peso(c.pending)} waiting to be verified`
                : undefined
          }
        />
      </section>

      {/* Phone only: reach the buyer in one tap */}
      {phone ? (
        <div className="-mt-2 grid grid-cols-2 gap-2 md:hidden">
          <a
            href={`tel:${phone}`}
            className="flex h-11 items-center justify-center gap-2 rounded-md border border-border/80 bg-card text-[0.875rem] font-medium text-ink active:bg-muted"
          >
            <Phone className="size-4" aria-hidden />
            Call {c.buyer.fullName.split(" ")[0]}
          </a>
          <a
            href={`sms:${phone}`}
            className="flex h-11 items-center justify-center gap-2 rounded-md border border-border/80 bg-card text-[0.875rem] font-medium text-ink active:bg-muted"
          >
            <MessageSquare className="size-4" aria-hidden />
            Text
          </a>
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 max-md:contents xl:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Schedule */}
        <section className="min-w-0 rounded-lg border border-border/80 bg-card max-md:order-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/80 px-6 py-5">
            <h2 className="text-[0.875rem] font-semibold text-ink">Payment schedule</h2>
            <p className="text-[0.8125rem] text-grey">Verified payments fill this in, oldest first.</p>
          </div>
          <ScheduleFold folded={folded} total={c.schedule.length}>
            <div className="relative overflow-x-auto">
              <table className="w-full text-[0.875rem] sm:min-w-[34rem]">
                <thead>
                  <tr className="border-b border-border/80 text-left font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">
                    <th className="hidden py-3 pr-3 pl-6 font-normal sm:table-cell">#</th>
                    <th className="py-3 pr-2 pl-4 font-normal sm:px-3">For</th>
                    <th className="hidden px-3 py-3 font-normal sm:table-cell">Due</th>
                    <th className="px-2 py-3 text-right font-normal sm:px-3">Amount</th>
                    <th className="py-3 pr-4 pl-2 font-normal sm:pr-6 sm:pl-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {paidLines.length && folded ? (
                    <tr className="text-grey group-data-[open=true]/fold:hidden sm:hidden">
                      <td className="py-2.5 pr-2 pl-4" colSpan={3}>
                        <span className="inline-flex items-center gap-1">
                          <Check className="size-3.5" /> {paidLines.length} paid ·{" "}
                          {peso(paidLines.reduce((n, l) => n + l.amount, 0))}
                        </span>
                      </td>
                    </tr>
                  ) : null}
                  {c.schedule.map((l) => (
                    <tr
                      key={l.number}
                      className={cn(l.state === "PAID" && "text-grey", !keep.has(l.number) && "max-sm:group-data-[open=false]/fold:hidden")}
                    >
                      <td className="hidden py-2.5 pr-3 pl-6 text-grey tabular-nums sm:table-cell">{l.number}</td>
                      <td className="py-2.5 pr-2 pl-4 whitespace-nowrap text-ink sm:px-3">
                        {l.label}
                        {/* On a phone the due date sits under the label */}
                        <span className="block text-[0.75rem] text-grey tabular-nums sm:hidden">{formatDay(l.dueOn)}</span>
                      </td>
                      <td className="hidden px-3 py-2.5 text-ink tabular-nums sm:table-cell">{formatDay(l.dueOn)}</td>
                      <td className="px-2 py-2.5 text-right text-ink tabular-nums sm:px-3">{peso(l.amount)}</td>
                      <td className="py-2.5 pr-4 pl-2 sm:pr-6 sm:pl-3">
                        <LineStatus line={l} cancelled={!open} />
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-border/80 font-medium">
                    <td className="hidden py-3 pr-3 pl-6 sm:table-cell" />
                    <td className="hidden px-3 py-3 text-ink sm:table-cell" colSpan={2}>
                      Total
                    </td>
                    <td className="py-3 pr-2 pl-4 text-ink sm:hidden">Total</td>
                    <td className="px-2 py-3 text-right text-ink tabular-nums sm:px-3">{peso(total)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </ScheduleFold>
        </section>

        {/* Side: people, terms, actions */}
        <div className="space-y-6 max-md:order-3">
          <Card title={c.coBuyers.length ? "Buyers" : "Buyer"} link={{ href: "/buyers", label: "Buyers" }}>
            <ContractBuyers
              contractId={c.id}
              main={c.buyer}
              others={c.coBuyers}
              choices={buyerChoices}
              canEdit={open && can(user.role, { contract: ["create"] })}
            />
          </Card>

          <Card title="Lot and agent" link={{ href: `/lots?lot=${encodeURIComponent(c.lot.code)}`, label: "On the map" }}>
            <dl className="space-y-1 text-[0.8125rem]">
              <Pair k="Lot" v={`${c.lot.code}, Block ${c.lot.block}`} />
              <Pair k="Area" v={`${formatNumber(c.lot.area)} sq.m.`} />
              {c.possession ? (
                // From the Contract to Sell: the lot is handed over once enough is paid and the site work is done.
                <div className="flex justify-between gap-4">
                  <dt className="text-grey">Possession</dt>
                  <dd className="text-right">
                    {c.possession.reached ? (
                      <span className="font-medium text-ink">
                        {c.possession.percent}% paid
                        {c.possession.reachedOn ? ` on ${formatDay(c.possession.reachedOn)}` : ""}
                      </span>
                    ) : (
                      <span className="text-ink tabular-nums">
                        At {c.possession.percent}% paid · {peso(c.possession.toGo)} to go
                      </span>
                    )}
                    <span className="block text-[0.75rem] text-grey">
                      {c.possession.reached ? "The buyer can take the lot once the site work is done." : "And once the site work is done."}
                    </span>
                  </dd>
                </div>
              ) : null}
              <Pair k="Agent" v={c.agent?.fullName ?? "None (direct sale)"} />
              {commissionRows.map((cm) => (
                <Pair
                  key={cm.id}
                  k={cm.role === "LEAD" ? `Lead: ${cm.agentName}` : "Commission"}
                  v={`${peso(cm.amount)} · ${COMMISSION_STATUS_LABEL[cm.status].toLowerCase()}`}
                />
              ))}
            </dl>
          </Card>

          <Card title="Terms">
            <dl className="space-y-1 text-[0.8125rem]">
              {c.cashDiscount ? (
                <Pair k="Cash buyer" v={`${peso(c.cashDiscount)} off the list price of ${peso(c.price + c.cashDiscount)}`} />
              ) : null}
              <Pair k="Reservation fee" v={c.reservationFee ? peso(c.reservationFee) : "None"} />
              {/* Paid all at once (a cash buyer): no down payment to show. */}
              {c.termMonths === 0 && c.reservationInDownPayment && c.downPayment <= c.reservationFee ? null : (
                <>
                  <Pair
                    k="Down payment"
                    v={`${peso(c.downPayment)}${c.downPaymentMonths > 1 ? ` over ${c.downPaymentMonths} months` : ""}${
                  c.downPaymentInterestRate ? `, ${c.downPaymentInterestRate}% a month interest` : ""
                }`}
                  />
                  {c.reservationFee ? (
                    <Pair k="" v={c.reservationInDownPayment ? "Includes the reservation fee" : "On top of the reservation fee"} />
                  ) : null}
                </>
              )}
              <Pair
                k="Balance"
                v={
                  c.termMonths
                    ? `In-house, ${c.termMonths} months, ${peso(c.monthly)} a month`
                    : c.balanceThrough && c.balanceThrough !== "IN_HOUSE"
                      ? `Through ${c.balanceThrough === "PAG_IBIG" ? "Pag-IBIG" : "a bank loan"}, in one payment`
                      : "In one payment"
                }
              />
              <Pair k="Interest" v={c.interestRate ? `${c.interestRate}% a year` : "None"} />
              <Pair k="Late penalty" v={c.penaltyRate ? `${c.penaltyRate}% a month` : "None"} />
            </dl>
          </Card>

          <Card title="Taxes and fees at transfer">
            <TaxSplit id={c.id} taxes={c.taxes} disabled={!open} />
          </Card>

          {open ? (
            <Card title="Actions">
              <div className="space-y-5">
                <EditContract
                  contract={{
                    id: c.id,
                    contractNo: c.contractNo,
                    status: c.status,
                    site: c.site.slug ?? "",
                    agentId: c.agent?.id ?? null,
                    price: c.price,
                    reservationFee: c.reservationFee,
                    reservationInDownPayment: c.reservationInDownPayment,
                    downPayment: c.downPayment,
                    downPaymentMonths: c.downPaymentMonths,
                    downPaymentInterestRate: c.downPaymentInterestRate,
                    termMonths: c.termMonths,
                    balanceThrough: c.balanceThrough,
                    interestRate: c.interestRate,
                    penaltyRate: c.penaltyRate,
                    reservedOn: c.reservedOn,
                    reservationExpiresOn: c.reservationExpiresOn,
                    downPaymentFirstDue: dpFirstDue,
                    balanceFirstDue,
                  }}
                  agents={agentChoices}
                  lock={termsLock}
                />
                {c.status === "RESERVED" ? (
                  <ExtendReservation id={c.id} reservedOn={c.reservedOn} current={c.reservationExpiresOn} today={c.today} />
                ) : null}
                {c.status !== "COMPLETED" ? (
                  <CancelContract
                    id={c.id}
                    lotCode={c.lot.code}
                    paid={c.paid}
                    noticesFirst={Boolean(c.forfeiture && !(c.forfeiture.next === "FORFEIT" && c.forfeiture.ready))}
                  />
                ) : null}
              </div>
            </Card>
          ) : null}

          <Card title="Made by mistake?">
            <DeleteContract
              id={c.id}
              contractNo={c.contractNo}
              lotCode={c.lot.code}
              fromReport={fromReport}
              cancelled={!open}
              block={deleteBlock}
            />
          </Card>
        </div>
      </div>

      <div className="max-md:order-2">
        <ContractPayments
          contract={{
            id: c.id,
            contractNo: c.contractNo,
            lotCode: c.lot.code,
            buyerName: c.buyer.fullName,
            paid: c.paid,
            pending: c.pending,
            lines: c.schedule,
          }}
          payments={c.payments}
          open={c.status === "RESERVED" || c.status === "ACTIVE"}
          today={c.today}
          suggestedReceipt={suggestedReceipt}
          meId={user.id}
          canRecord={can(user.role, { payment: ["record"] })}
          canVerify={can(user.role, { payment: ["verify"] })}
          canVoid={can(user.role, { payment: ["void"] })}
        />
      </div>

      <section className="rounded-lg border border-border/80 bg-card max-md:order-4">
        <History events={events} describe={describeContractEvent} />
      </section>
    </div>
  );
}

function LineStatus({ line, cancelled }: { line: AllocatedLine; cancelled: boolean }) {
  if (cancelled && line.state !== "PAID") return <span className="text-grey">—</span>;
  switch (line.state) {
    case "PAID":
      return (
        <span className="inline-flex items-center gap-1 text-grey">
          <Check className="size-3.5" /> Paid
        </span>
      );
    case "LATE":
      return (
        <span className="font-medium text-cherry">
          Late{line.paid ? ` · ${peso(line.amount - line.paid)} left` : ""}
        </span>
      );
    case "PARTIAL":
      return <span className="text-ink">{peso(line.amount - line.paid)} left</span>;
    case "DUE":
      return <span className="font-medium text-ink">Due today</span>;
    default:
      return <span className="text-grey">Upcoming</span>;
  }
}

function Figure({ label, value, note, danger }: { label: string; value: string; note?: string; danger?: boolean }) {
  return (
    <div className="border-border/80 px-6 py-5 not-last:border-r max-lg:nth-[2]:border-r-0 max-lg:nth-[-n+2]:border-b">
      <p className="font-mono text-[0.6875rem] tracking-[0.14em] text-grey uppercase">{label}</p>
      <p className={cn("mt-1.5 text-[1.25rem] font-semibold tracking-[-0.01em] tabular-nums", danger ? "text-cherry" : "text-ink")}>
        {value}
      </p>
      {note ? <p className="mt-0.5 text-[0.75rem] text-grey">{note}</p> : null}
    </div>
  );
}

function Card({
  title,
  link,
  children,
}: {
  title: string;
  link?: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border/80 bg-card p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-[0.875rem] font-semibold text-ink">{title}</h2>
        {link ? (
          <Link href={link.href} className="flex items-center gap-1 text-[0.8125rem] text-grey hover:text-ink">
            {link.label}
            <ArrowUpRight className="size-3.5" />
          </Link>
        ) : null}
      </div>
      {children}
    </section>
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

function ContractSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Skeleton className="h-3 w-32" />
        <Skeleton className="h-8 w-72" />
      </div>
      <Skeleton className="h-24 rounded-lg" />
      <Skeleton className="h-[28rem] rounded-lg" />
    </div>
  );
}

/**
 * What missed payments mean under the Contract to Sell. A default never cancels anything
 * here: ending the contract stays the owner's decision, after the 3 notices below it.
 */
function StandingNotice({ standing, late }: { standing: Standing; late: number }) {
  const serious = standing.level === "DEFAULT";
  return (
    <section
      className={cn(
        "rounded-lg border px-5 py-4 text-[0.875rem]",
        serious ? "border-cherry/40 bg-cherry/[0.04]" : standing.level === "AT_RISK" ? "border-cherry/30 bg-card" : "border-border/80 bg-card",
      )}
    >
      <p className={cn("flex items-center gap-2 font-medium", standing.level === "MISSED" ? "text-ink" : "text-cherry")}>
        <TriangleAlert className="size-4 shrink-0" aria-hidden />
        {serious
          ? `In default since ${formatDay(standing.defaultSince!)}`
          : standing.level === "AT_RISK"
            ? `${standing.missed} payments missed in a row: one more is a default`
            : "1 payment missed"}
      </p>
      <p className="mt-1 text-grey">
        {serious ? (
          <>
            {standing.missed} payments missed in a row, {peso(late)} unpaid. Under the Contract to Sell, AAA Realty may now end the
            contract. Parcela doesn&apos;t cancel anything by itself: if the owner decides to, send the 3 notices below first. A
            buyer who has paid for 2 years or more may be owed a refund under the Maceda Law (RA 6552).
          </>
        ) : standing.level === "AT_RISK" ? (
          <>
            {peso(late)} unpaid since {formatDay(standing.firstMissedOn!)}. Under the Contract to Sell, missing{" "}
            {MISSED_FOR_DEFAULT} monthly payments in a row puts the contract in default. Contact the buyer before the next due
            day.
          </>
        ) : (
          <>
            {peso(late)} was due {formatDay(standing.firstMissedOn!)}. The contract gives a grace period until{" "}
            {formatDay(standing.graceUntil!)}.
          </>
        )}
      </p>
    </section>
  );
}
