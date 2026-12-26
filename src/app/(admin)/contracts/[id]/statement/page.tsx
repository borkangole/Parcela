// A buyer's statement of account: what they owe, what they've paid, and what's due, as of
// today. Made to print on one or more A4 pages, or to save as a PDF and send to the buyer.
// Only verified payments count, the same as everywhere else.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PrintButton } from "@/components/app/print-button";
import { Skeleton } from "@/components/ui/skeleton";
import { type AllocatedLine, describeStanding } from "@/lib/contracts";
import { formatDayWithYear } from "@/lib/dates";
import { formatNumber, formatPesoExact } from "@/lib/format";
import { PAYMENT_METHOD_LABEL, penaltySoFar } from "@/lib/payments";
import { buyerNames, getContract } from "@/lib/queries/contracts";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Statement of account | Parcela" };

const peso = (c: number) => formatPesoExact(c / 100);

export default function StatementPage({ params }: PageProps<"/contracts/[id]/statement">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[60rem] w-full max-w-[52rem] rounded-lg" />}>
      <Statement params={params} />
    </Suspense>
  );
}

async function Statement({ params }: Pick<PageProps<"/contracts/[id]/statement">, "params">) {
  await connection();
  const user = await requirePermission({ contract: ["view"] });
  const { id } = await params;
  const c = await getContract(id);
  if (!c) notFound();

  const cancelled = c.status === "CANCELLED";
  const total = c.schedule.reduce((n, l) => n + l.amount, 0);
  const balance = Math.max(total - c.paid, 0);
  const lateLines = c.schedule.filter((l) => l.state === "LATE");
  const late = lateLines.reduce((n, l) => n + l.amount - l.paid, 0);
  const lateSince = lateLines[0]?.dueOn ?? null;
  const penalty = penaltySoFar(late, lateSince, c.penaltyRate, c.today);
  const notice = describeStanding(c.standing);
  const dueToday = c.schedule.filter((l) => l.state === "DUE").reduce((n, l) => n + l.amount - l.paid, 0);
  const next = c.schedule.find((l) => l.state === "UPCOMING" || l.state === "PARTIAL");
  const received = c.payments.filter((p) => p.status === "VERIFIED").sort((a, b) => a.paidOn.localeCompare(b.paidOn));
  const receivedTotal = received.reduce((n, p) => n + p.amount, 0);
  const asOf = formatDayWithYear(c.today);

  // Paid and late lines in full, then the next few; the rest of a long plan on one line,
  // so a 60-month contract still fits on a page or two.
  const NEXT_SHOWN = 3;
  const firstAhead = c.schedule.findIndex((l) => l.state === "UPCOMING" || l.state === "PARTIAL" || l.state === "DUE");
  const cut = firstAhead < 0 ? c.schedule.length : firstAhead + NEXT_SHOWN;
  const shown = c.schedule.slice(0, cut);
  const later = cancelled ? [] : c.schedule.slice(cut);
  const laterTotal = later.reduce((n, l) => n + l.amount, 0);
  const laterSame = later.length > 0 && later.every((l) => l.amount === later[0].amount);

  return (
    <div className="dash-enter space-y-6">
      {/* On screen only: where this is, and the print button */}
      <div className="mx-auto flex max-w-[52rem] flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
          <Link href="/contracts" className="hover:text-ink">
            Contracts
          </Link>{" "}
          /{" "}
          <Link href={`/contracts/${c.id}`} className="hover:text-ink">
            {c.contractNo}
          </Link>{" "}
          / Statement
        </p>
        <div className="flex items-center gap-2">
          <Link
            href={`/contracts/${c.id}`}
            className="inline-flex h-9 items-center rounded-md px-3 text-[0.875rem] text-grey transition-colors hover:text-ink"
          >
            Back to contract
          </Link>
          <PrintButton />
        </div>
      </div>

      {/* The statement itself: a sheet on screen, the page itself when printed */}
      <article className="mx-auto max-w-[52rem] rounded-lg border border-border/80 bg-white px-10 py-10 text-ink shadow-xs print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-ink pb-6">
          <div>
            <p className="text-[1.125rem] font-semibold tracking-[-0.01em]">AAAC Corporation</p>
            <p className="mt-1 text-[0.8125rem] text-grey">
              {c.site.name}
              {c.site.location ? ` · ${c.site.location}` : ""}
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono text-[0.75rem] font-medium tracking-[0.2em] uppercase">Statement of account</p>
            <p className="mt-1 text-[0.8125rem] text-grey">As of {asOf}</p>
            <p className="text-[0.8125rem] text-grey">Contract {c.contractNo}</p>
          </div>
        </header>

        {cancelled ? (
          <p className="mt-6 border-l-2 border-cherry bg-muted/50 px-4 py-3 text-[0.8125rem]">
            This contract was {c.forfeited ? "forfeited" : "cancelled"}{c.cancelledAt ? ` on ${formatDayWithYear(c.cancelledAt.slice(0, 10))}` : ""}.
            {c.refund !== null ? ` Refund: ${peso(c.refund)}.` : ""} Nothing more is due.
          </p>
        ) : null}

        {/* Who and what */}
        <section className="mt-6 grid grid-cols-1 gap-6 text-[0.8125rem] sm:grid-cols-2 print:grid-cols-2">
          <div>
            <Label>{c.coBuyers.length ? "Buyers" : "Buyer"}</Label>
            <p className="mt-1.5 text-[0.9375rem] font-medium">{buyerNames(c.buyer.fullName, c.coBuyers)}</p>
            {c.buyer.address ? <p className="text-grey">{c.buyer.address}</p> : null}
            {[c.buyer.phone, c.buyer.email].filter(Boolean).length ? (
              <p className="text-grey">{[c.buyer.phone, c.buyer.email].filter(Boolean).join(" · ")}</p>
            ) : null}
          </div>
          <div>
            <Label>Lot</Label>
            <p className="mt-1.5 text-[0.9375rem] font-medium">
              Lot {c.lot.code}
              {c.lot.block ? `, Block ${c.lot.block}` : ""}
            </p>
            <p className="text-grey">
              {formatNumber(c.lot.area)} sq.m. · {c.site.name}
            </p>
            <p className="text-grey">
              Reserved {formatDayWithYear(c.reservedOn)}
              {c.agent ? ` · Agent: ${c.agent.fullName}` : ""}
            </p>
            {c.possession && c.status !== "COMPLETED" ? (
              // The contract's Possession of Property clause, in plain words.
              <p className="text-grey">
                {c.possession.reached
                  ? `${c.possession.percent}% paid${
                      c.possession.reachedOn ? ` on ${formatDayWithYear(c.possession.reachedOn)}` : ""
                    }: the lot can be handed over once the site work is done.`
                  : `The lot is handed over once ${c.possession.percent}% is paid (${peso(c.possession.toGo)} more) and the site work is done.`}
              </p>
            ) : null}
          </div>
        </section>

        {/* The money at a glance */}
        <section className="mt-6 grid grid-cols-2 border border-ink/80 sm:grid-cols-4 print:grid-cols-4">
          <Sum label="Total to pay" value={peso(total)} note={c.interestRate ? `Includes ${c.interestRate}% interest a year` : "Contract price"} />
          <Sum label="Paid to date" value={peso(c.paid)} note={total ? `${Math.round((c.paid / total) * 100)}% of the total` : undefined} />
          <Sum label="Balance" value={peso(cancelled ? 0 : balance)} note={cancelled ? (c.forfeited ? "Forfeited" : "Cancelled") : undefined} />
          {cancelled ? (
            <Sum label="Due now" value={peso(0)} last />
          ) : late > 0 ? (
            <Sum
              label="Due now"
              value={peso(late + penalty + dueToday)}
              note={`${peso(late)} past due since ${formatDayWithYear(lateSince!)}${penalty ? `, plus ${peso(penalty)} late penalty` : ""}`}
              alert
              last
            />
          ) : dueToday > 0 ? (
            <Sum label="Due today" value={peso(dueToday)} last />
          ) : next ? (
            <Sum label="Next payment" value={peso(next.amount - next.paid)} note={`Due ${formatDayWithYear(next.dueOn)}`} last />
          ) : (
            <Sum label="Due now" value={peso(0)} note="Fully paid" last />
          )}
        </section>

        {/* Missed payments, in the Contract to Sell's own terms */}
        {!cancelled && notice ? (
          <p className="mt-3 border-l-2 border-cherry pl-3 text-[0.75rem] leading-snug text-ink">{notice}</p>
        ) : null}

        {/* The schedule, filled in by what's been paid */}
        <section className="mt-8">
          <h2 className="text-[0.875rem] font-semibold">Payment schedule</h2>
          <table className="mt-3 w-full text-[0.8125rem]">
            <thead>
              <tr className="border-b border-ink/80 text-left font-mono text-[0.625rem] tracking-[0.14em] text-grey uppercase">
                <th className="py-2 pr-2 font-normal">#</th>
                <th className="px-2 py-2 font-normal">For</th>
                <th className="px-2 py-2 font-normal">Due</th>
                <th className="px-2 py-2 text-right font-normal">Amount</th>
                <th className="px-2 py-2 text-right font-normal">Paid</th>
                <th className="py-2 pl-2 text-right font-normal">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {(cancelled ? c.schedule : shown).map((l) => (
                <tr key={l.number} className={cn(l.state === "LATE" && !cancelled && "font-medium text-cherry")}>
                  <td className="py-1.5 pr-2 text-grey tabular-nums">{l.number}</td>
                  <td className="px-2 py-1.5">{l.label}</td>
                  <td className="px-2 py-1.5 tabular-nums">{formatDayWithYear(l.dueOn)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{peso(l.amount)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{l.paid ? peso(l.paid) : "—"}</td>
                  <td className="py-1.5 pl-2 text-right">{lineStatus(l, cancelled)}</td>
                </tr>
              ))}
              {later.length ? (
                <tr className="text-grey">
                  <td className="py-1.5 pr-2 tabular-nums">
                    {later[0].number}–{later.at(-1)!.number}
                  </td>
                  <td className="px-2 py-1.5" colSpan={2}>
                    {later.length} more payments
                    {laterSame ? ` of ${peso(later[0].amount)}` : ""}, {formatDayWithYear(later[0].dueOn)} to{" "}
                    {formatDayWithYear(later.at(-1)!.dueOn)}
                  </td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{peso(laterTotal)}</td>
                  <td className="px-2 py-1.5 text-right">—</td>
                  <td className="py-1.5 pl-2" />
                </tr>
              ) : null}
            </tbody>
            <tfoot>
              <tr className="border-t border-ink/80 font-medium">
                <td className="py-2 pr-2" />
                <td className="px-2 py-2" colSpan={2}>
                  Total
                </td>
                <td className="px-2 py-2 text-right tabular-nums">{peso(total)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{peso(c.paid)}</td>
                <td className="py-2 pl-2" />
              </tr>
            </tfoot>
          </table>
        </section>

        {/* Every verified payment */}
        <section className="mt-8 break-inside-avoid-page">
          <h2 className="text-[0.875rem] font-semibold">Payments received</h2>
          {received.length ? (
            <table className="mt-3 w-full text-[0.8125rem]">
              <thead>
                <tr className="border-b border-ink/80 text-left font-mono text-[0.625rem] tracking-[0.14em] text-grey uppercase">
                  <th className="py-2 pr-2 font-normal">Date</th>
                  <th className="px-2 py-2 font-normal">Receipt</th>
                  <th className="px-2 py-2 font-normal">Method</th>
                  <th className="px-2 py-2 font-normal">Reference</th>
                  <th className="py-2 pl-2 text-right font-normal">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {received.map((p) => (
                  <tr key={p.id}>
                    <td className="py-1.5 pr-2 tabular-nums">{formatDayWithYear(p.paidOn)}</td>
                    <td className="px-2 py-1.5 font-mono text-[0.75rem]">{p.receiptNo}</td>
                    <td className="px-2 py-1.5">{PAYMENT_METHOD_LABEL[p.method]}</td>
                    <td className="px-2 py-1.5 text-grey">{p.referenceNo ?? "—"}</td>
                    <td className="py-1.5 pl-2 text-right tabular-nums">{peso(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-ink/80 font-medium">
                  <td className="py-2 pr-2" colSpan={4}>
                    Total received
                  </td>
                  <td className="py-2 pl-2 text-right tabular-nums">{peso(receivedTotal)}</td>
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="mt-2 text-[0.8125rem] text-grey">No payments received yet.</p>
          )}
          {c.pending ? (
            <p className="mt-2 text-[0.8125rem] text-grey">
              {peso(c.pending)} more has been received and is being checked. It will show here once verified.
            </p>
          ) : null}
        </section>

        {/* Terms, and the small print */}
        <section className="mt-8 grid grid-cols-2 gap-x-6 gap-y-1 border-t border-border/80 pt-5 text-[0.75rem] text-grey sm:grid-cols-3 print:grid-cols-3">
          <Term k="Contract price" v={c.cashDiscount ? `${peso(c.price)} (${peso(c.cashDiscount)} cash discount)` : peso(c.price)} />
          <Term k="Reservation fee" v={peso(c.reservationFee)} />
          <Term
            k="Down payment"
            v={`${peso(c.downPayment)}${c.downPaymentMonths > 1 ? ` over ${c.downPaymentMonths} months` : ""}${
                  c.downPaymentInterestRate ? `, ${c.downPaymentInterestRate}% a month interest` : ""
                }`}
          />
          <Term
            k="Balance"
            v={
              c.termMonths
                ? `${peso(c.monthly)} × ${c.termMonths} months`
                : c.balanceThrough && c.balanceThrough !== "IN_HOUSE"
                  ? `Through ${c.balanceThrough === "PAG_IBIG" ? "Pag-IBIG" : "a bank loan"}, in one payment`
                  : "In one payment"
            }
          />
          <Term k="Interest" v={c.interestRate ? `${c.interestRate}% a year` : "None"} />
          <Term k="Late penalty" v={c.penaltyRate ? `${c.penaltyRate}% a month on late amounts` : "None"} />
        </section>

        <footer className="mt-8 space-y-1 text-[0.75rem] text-grey">
          <p>
            Payments count once AAAC Corporation has verified them. Anything paid after {asOf}, or still being checked,
            isn&apos;t included yet. Please quote contract {c.contractNo} with every payment.
          </p>
          <p>
            Prepared by {user.name} on {asOf}.
          </p>
        </footer>
      </article>
    </div>
  );
}

function lineStatus(l: AllocatedLine, cancelled: boolean) {
  if (cancelled && l.state !== "PAID") return "—";
  switch (l.state) {
    case "PAID":
      return "Paid";
    case "LATE":
      return "Late";
    case "PARTIAL":
      return "Part paid";
    case "DUE":
      return "Due today";
    default:
      return "";
  }
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-[0.625rem] tracking-[0.16em] text-grey uppercase">{children}</p>;
}

function Sum({
  label,
  value,
  note,
  alert,
  last,
}: {
  label: string;
  value: string;
  note?: string;
  alert?: boolean;
  last?: boolean;
}) {
  return (
    <div
      className={cn(
        "border-ink/80 px-4 py-3 max-sm:nth-[-n+2]:border-b sm:border-r print:border-r print:border-b-0",
        last && "sm:border-r-0 print:border-r-0",
        "max-sm:odd:border-r",
        alert && "bg-cherry/5",
      )}
    >
      <Label>{label}</Label>
      <p className={cn("mt-1 text-[1.0625rem] font-semibold tabular-nums", alert && "text-cherry")}>{value}</p>
      {note ? <p className="mt-0.5 text-[0.6875rem] leading-snug text-grey">{note}</p> : null}
    </div>
  );
}

function Term({ k, v }: { k: string; v: string }) {
  return (
    <p>
      <span className="text-ink">{k}:</span> {v}
    </p>
  );
}
