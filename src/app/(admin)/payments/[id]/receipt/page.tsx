// A receipt for one payment, to hand to the buyer: who paid, how much (in figures and in
// words), for which lot, what it paid for, and what is left. Prints two copies on one A4
// sheet, the buyer's and the office's, with a line to cut between them.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PrintButton } from "@/components/app/print-button";
import { Skeleton } from "@/components/ui/skeleton";
import { dateToDay, formatDayWithYear } from "@/lib/dates";
import { formatPesoExact } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/payments";
import { buyerNames, getContract, getPaymentContractId } from "@/lib/queries/contracts";
import { type AppliedLine, appliedTo, pesosInWords } from "@/lib/receipt";
import { requirePermission } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Receipt | Parcela" };

const peso = (c: number) => formatPesoExact(c / 100);

/** Lines listed on the receipt; a payment that covers more says the rest in one line. */
const LINES_SHOWN = 4;

export default function ReceiptPage({ params, searchParams }: PageProps<"/payments/[id]/receipt">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto h-[40rem] w-full max-w-[52rem] rounded-lg" />}>
      <Receipt params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Receipt({ params, searchParams }: Pick<PageProps<"/payments/[id]/receipt">, "params" | "searchParams">) {
  await connection();
  const user = await requirePermission({ payment: ["view"] });
  const { id } = await params;
  const one = (await searchParams).copies === "1";

  const contractId = await getPaymentContractId(id);
  const c = contractId ? await getContract(contractId) : null;
  const p = c?.payments.find((x) => x.id === id);
  if (!c || !p) notFound();

  // What was paid ahead of this payment decides what it paid for. Verified payments
  // count in the order they were paid; one still being checked comes after all of them.
  const inOrder = (a: typeof p, b: typeof p) => a.paidOn.localeCompare(b.paidOn) || a.recordedAt.localeCompare(b.recordedAt);
  const counted = c.payments.filter((x) => x.status !== "VOID").sort(inOrder);
  const verifiedBefore = counted.filter((x) => x.status === "VERIFIED" && inOrder(x, p) < 0);
  const pendingBefore = counted.filter((x) => x.status === "PENDING" && inOrder(x, p) < 0);
  const before =
    p.status === "PENDING"
      ? c.paid + pendingBefore.reduce((n, x) => n + x.amount, 0)
      : verifiedBefore.reduce((n, x) => n + x.amount, 0);
  const total = c.schedule.reduce((n, l) => n + l.amount, 0);
  const applied = p.status === "VOID" ? null : appliedTo(c.schedule, before, p.amount);
  const balanceAfter = Math.max(total - before - p.amount, 0);

  const copy = {
    c,
    p,
    applied,
    balanceAfter,
    printedOn: formatDayWithYear(c.today),
    printedBy: user.name,
  };

  return (
    <div className="dash-enter space-y-6">
      {/* On screen only: where this is, how many copies, and the print button */}
      <div className="mx-auto flex max-w-[52rem] flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="font-mono text-[0.6875rem] tracking-[0.2em] text-grey uppercase">
          <Link href="/payments" className="hover:text-ink">
            Payments
          </Link>{" "}
          /{" "}
          <Link href={`/contracts/${c.id}`} className="hover:text-ink">
            {c.contractNo}
          </Link>{" "}
          / Receipt {p.receiptNo}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border/80 p-0.5 text-[0.8125rem]" role="group" aria-label="Copies">
            <CopiesLink href={`/payments/${p.id}/receipt`} active={!one}>
              Buyer + office copy
            </CopiesLink>
            <CopiesLink href={`/payments/${p.id}/receipt?copies=1`} active={one}>
              One copy
            </CopiesLink>
          </div>
          <Link
            href={`/contracts/${c.id}`}
            className="inline-flex h-9 items-center rounded-md px-3 text-[0.875rem] text-grey transition-colors hover:text-ink"
          >
            Back to contract
          </Link>
          <PrintButton>Print receipt</PrintButton>
        </div>
      </div>

      {/* The sheet: an A4 page on screen, the page itself when printed */}
      <article className="mx-auto max-w-[52rem] rounded-lg border border-border/80 bg-white px-10 py-8 text-ink shadow-xs print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <Copy {...copy} label={one ? null : "Buyer's copy"} />
        {one ? null : (
          <>
            <div className="relative my-8 border-t border-dashed border-silver print:my-[9mm]" aria-hidden>
              <span className="absolute -top-2 left-1/2 -translate-x-1/2 bg-white px-3 font-mono text-[0.5625rem] tracking-[0.2em] text-grey uppercase">
                Cut here
              </span>
            </div>
            <Copy {...copy} label="Office copy" />
          </>
        )}
      </article>
    </div>
  );
}

type CopyProps = {
  c: NonNullable<Awaited<ReturnType<typeof getContract>>>;
  p: NonNullable<Awaited<ReturnType<typeof getContract>>>["payments"][number];
  applied: { lines: AppliedLine[]; extra: number } | null;
  balanceAfter: number;
  printedOn: string;
  printedBy: string;
  label: string | null;
};

function Copy({ c, p, applied, balanceAfter, printedOn, printedBy, label }: CopyProps) {
  const voided = p.status === "VOID";
  const pending = p.status === "PENDING";
  const shown = applied?.lines.slice(0, LINES_SHOWN) ?? [];
  const more = applied?.lines.slice(LINES_SHOWN) ?? [];
  const moreTotal = more.reduce((n, l) => n + l.applied, 0);

  return (
    <section className="relative break-inside-avoid" aria-label={label ?? "Receipt"}>
      {voided ? (
        <p
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-12 rounded-md border-4 border-cherry/70 px-6 py-1 text-[3.5rem] font-bold tracking-[0.2em] text-cherry/70"
        >
          VOID
        </p>
      ) : null}

      <header className="flex items-start justify-between gap-6 border-b-2 border-ink pb-4">
        <div>
          <p className="text-[1.0625rem] font-semibold tracking-[-0.01em]">AAAC Corporation</p>
          <p className="mt-0.5 text-[0.75rem] text-grey">
            {c.site.name}
            {c.site.location ? ` · ${c.site.location}` : ""}
          </p>
        </div>
        <div className="text-right">
          {label ? <p className="mb-1 font-mono text-[0.5625rem] tracking-[0.2em] text-grey uppercase">{label}</p> : null}
          <p className="font-mono text-[0.75rem] font-medium tracking-[0.2em] uppercase">Acknowledgement receipt</p>
          <p className="mt-0.5 text-[0.8125rem]">
            No. <span className="font-mono font-medium">{p.receiptNo}</span>
          </p>
          <p className="text-[0.75rem] text-grey">{formatDayWithYear(p.paidOn)}</p>
        </div>
      </header>

      {/* Received from … the sum of … for … */}
      <dl className="mt-4 grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-[0.8125rem]">
        <dt className="text-grey">Received from</dt>
        <dd className="text-[0.9375rem] font-medium">{buyerNames(c.buyer.fullName, c.coBuyers)}</dd>

        <dt className="text-grey">The sum of</dt>
        <dd>
          <p className="font-medium">{pesosInWords(p.amount)}</p>
          <p className={cn("mt-0.5 text-[1.375rem] leading-tight font-semibold tabular-nums", voided && "line-through")}>
            {peso(p.amount)}
          </p>
        </dd>

        <dt className="text-grey">For</dt>
        <dd>
          Lot {c.lot.code}
          {c.lot.block ? `, Block ${c.lot.block}` : ""}, {c.site.name} · Contract {c.contractNo}
        </dd>

        <dt className="text-grey">Paid by</dt>
        <dd>
          {PAYMENT_METHOD_LABEL[p.method]}
          {p.referenceNo ? (
            <>
              {" "}
              · Ref. <span className="font-mono text-[0.75rem]">{p.referenceNo}</span>
            </>
          ) : null}
        </dd>
      </dl>

      {voided ? (
        <p className="mt-4 border-l-2 border-cherry bg-muted/50 px-3 py-2 text-[0.75rem]">
          Voided{p.voidedAt ? ` on ${formatDayWithYear(dateToDay(new Date(p.voidedAt)))}` : ""}
          {p.voidedBy ? ` by ${p.voidedBy}` : ""}: {p.voidReason}. This payment does not count toward the balance.
        </p>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-[minmax(0,1fr)_13rem] print:grid-cols-[minmax(0,1fr)_13rem]">
          {/* What this payment paid for */}
          <div>
            <p className="font-mono text-[0.5625rem] tracking-[0.16em] text-grey uppercase">
              {pending ? "Will pay for, once verified" : "Applied to"}
            </p>
            <table className="mt-1 w-full text-[0.75rem]">
              <tbody className="divide-y divide-border/70">
                {shown.map((l) => (
                  <tr key={l.number}>
                    <td className="py-1 pr-2">{l.label}</td>
                    <td className="py-1 pr-2 text-grey tabular-nums">Due {formatDayWithYear(l.dueOn)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{peso(l.applied)}</td>
                    <td className="py-1 text-right text-grey">
                      {l.settled
                        ? pending
                          ? l.applied === l.amount
                            ? "Pays it in full"
                            : "Finishes it"
                          : l.applied === l.amount
                            ? "Paid in full"
                            : "Now paid in full"
                        : `Part of ${peso(l.amount)}`}
                    </td>
                  </tr>
                ))}
                {more.length ? (
                  <tr className="text-grey">
                    <td className="py-1 pr-2" colSpan={2}>
                      {more.length} more: {more[0].label} to {more.at(-1)!.label}
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums">{peso(moreTotal)}</td>
                    <td className="py-1" />
                  </tr>
                ) : null}
                {applied?.extra ? (
                  <tr className="text-grey">
                    <td className="py-1 pr-2" colSpan={2}>
                      More than the schedule
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums">{peso(applied.extra)}</td>
                    <td className="py-1" />
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          {/* What is left */}
          <div className="self-start border border-ink/80 px-4 py-3">
            <p className="font-mono text-[0.5625rem] tracking-[0.16em] text-grey uppercase">Balance after this payment</p>
            <p className="mt-1 text-[1.0625rem] font-semibold tabular-nums">{peso(balanceAfter)}</p>
            <p className="mt-0.5 text-[0.6875rem] leading-snug text-grey">
              {balanceAfter === 0 ? "Fully paid" : pending ? "Once this payment is verified" : `As of ${formatDayWithYear(p.paidOn)}`}
            </p>
          </div>
        </div>
      )}

      {pending ? (
        <p className="mt-3 text-[0.75rem] text-grey">
          This payment is being checked. It counts toward the balance once AAAC Corporation verifies it.
        </p>
      ) : null}

      {/* Signature, and the small print */}
      <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
        <p className="max-w-[26rem] text-[0.6875rem] leading-snug text-grey">
          This acknowledges a payment received. It is not an official receipt or a sales invoice. Please quote contract{" "}
          {c.contractNo} with every payment. Printed {printedOn} by {printedBy}.
        </p>
        <div className="w-56 text-center">
          <div className="h-8 border-b border-ink" />
          <p className="mt-1 text-[0.75rem] font-medium">{p.recordedBy ?? " "}</p>
          <p className="text-[0.6875rem] text-grey">Received by</p>
        </div>
      </div>
    </section>
  );
}

function CopiesLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      replace
      scroll={false}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex h-8 items-center rounded-[5px] px-2.5 transition-colors",
        active ? "bg-ink text-white" : "text-grey hover:text-ink",
      )}
    >
      {children}
    </Link>
  );
}
